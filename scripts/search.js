import "./config.js";
import { fetchIcecatProduct } from "./icecat.js";

const workerUrl = "https://snowy-pine-57a7.hung027558.workers.dev";

async function decompressGzipMember(bytes) {
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  const chunks = [];

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
  }

  return chunks;
}

async function fetchXml(path, label) {
  const response = await fetch(`${workerUrl}${path}`);
  if (!response.ok) {
    throw new Error(`${label} request failed: ${response.status} ${response.statusText}`);
  }

  const compressedBytes = new Uint8Array(await response.arrayBuffer());
  const memberStarts = [0];

  for (let i = 1; i < compressedBytes.length - 2; i++) {
    if (
      compressedBytes[i] === 0x1f &&
      compressedBytes[i + 1] === 0x8b &&
      compressedBytes[i + 2] === 0x08
    ) {
      memberStarts.push(i);
    }
  }

  const decoder = new TextDecoder();
  const xmlChunks = [];
  let memberStart = 0;

  while (memberStart < compressedBytes.length) {
    const possibleEnds = memberStarts
      .filter((start) => start > memberStart)
      .concat(compressedBytes.length);
    let memberChunks;
    let memberEnd;
    let lastError;

    for (const candidateEnd of possibleEnds) {
      try {
        memberChunks = await decompressGzipMember(
          compressedBytes.subarray(memberStart, candidateEnd)
        );
        memberEnd = candidateEnd;
        break;
      } catch (error) {
        lastError = error;
      }
    }

    if (memberChunks === undefined || memberEnd === undefined) {
      throw new Error(
        `Could not decode ${label} gzip member at byte ${memberStart}: ${String(lastError)}`
      );
    }

    for (const chunk of memberChunks) {
      xmlChunks.push(decoder.decode(chunk, { stream: true }));
    }
    memberStart = memberEnd;
  }

  const xmlText = xmlChunks.join("") + decoder.decode();
  if (!xmlText) {
    throw new Error(`${label} XML is empty`);
  }

  return xmlText;
}

const [productsXml, suppliersXml] = await Promise.all([
  fetchXml("/daily-index.xml.gz", "Product index"),
  fetchXml("/suppliers.xml.gz", "Supplier list"),
]);

const productIds = [
  ...new Set(
    [...productsXml.matchAll(/Product_ID="(.*?)" Updated=/g)].map(
      (match) => match[1]
    )
  ),
];
const supplierNamePattern = /(?<!langid="[^"]{1,2}"\s)Name="(.*?)"\s[SU]/gs;
const rawBrands = [
  ...new Set(
    [...suppliersXml.matchAll(supplierNamePattern)]
      .map((match) => match[1])
      .filter(Boolean)
  ),
];
const brands = rawBrands.map((brand) => {
  const parsed = new DOMParser().parseFromString(
    `<brand>${brand}</brand>`,
    "application/xml"
  );
  const parserError = parsed.querySelector("parsererror");
  if (parserError) {
    throw new Error(`Could not decode supplier name: ${brand}`);
  }
  return parsed.documentElement.textContent;
});

const params = new URLSearchParams(window.location.search);
const sectionParam = params.get("section");
const brandSection = sectionParam === null ? 0 : Number(sectionParam);
const brandsPerPage = 100;
const pageCount = Math.ceil(brands.length / brandsPerPage);

if (
  !Number.isSafeInteger(brandSection) ||
  brandSection < 0 ||
  (pageCount === 0 ? brandSection !== 0 : brandSection >= pageCount)
) {
  throw new Error("Company page must be a valid non-negative integer");
}

const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-input");
const brandDropdown = document.getElementById("brandDropdown");
const familyDropdown = document.getElementById("familyDropdown");
const results = document.getElementById("results");
const searchStatus = document.getElementById("search-status");
const searchCount = document.getElementById("search-count");
const previousPage = document.getElementById("prev");
const currentPage = document.getElementById("cur");
const nextPage = document.getElementById("next");

for (const brand of brands.slice(
  brandSection * brandsPerPage,
  (brandSection + 1) * brandsPerPage
)) {
  const option = document.createElement("option");
  option.value = brand;
  option.textContent = brand;
  brandDropdown.append(option);
}

currentPage.textContent = pageCount
  ? `${brandSection + 1} / ${pageCount}`
  : "No companies";
previousPage.hidden = brandSection === 0;
nextPage.hidden = brandSection + 1 >= pageCount;
previousPage.href = `?section=${brandSection - 1}`;
nextPage.href = `?section=${brandSection + 1}`;

let activeSearchId = 0;
let activeSearchTokens = [];
let loadedBrandProducts = [];
let visibleResultCount = 0;
const knownFamilies = new Set();

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function tokenizeQuery(query) {
  return normalizeText(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function getIcecatText(value) {
  if (typeof value === "string" || typeof value === "number") {
    return String(value).trim();
  }
  if (value && typeof value === "object" && "Value" in value) {
    return getIcecatText(value.Value);
  }
  return "";
}

function resetFamilies(brand) {
  knownFamilies.clear();
  const option = document.createElement("option");
  option.value = "";
  option.textContent = brand ? "All product families" : "Select a company first";
  familyDropdown.replaceChildren(option);
  familyDropdown.disabled = !brand;
}

function addFamilyOption(family) {
  const normalizedFamily = normalizeText(family);
  if (!normalizedFamily || knownFamilies.has(normalizedFamily)) return;

  knownFamilies.add(normalizedFamily);
  const options = [...familyDropdown.options].slice(1);
  const option = document.createElement("option");
  option.value = normalizedFamily;
  option.textContent = family;
  options.push(option);
  options.sort((left, right) => left.textContent.localeCompare(right.textContent));
  const selectedFamily = familyDropdown.value;
  const allFamiliesOption = familyDropdown.options[0];
  familyDropdown.replaceChildren(allFamiliesOption, ...options);
  familyDropdown.value = selectedFamily;
}

function productMatchesQuery(product, tokens) {
  if (tokens.length === 0) return true;
  return tokens.some((token) => product.searchText.includes(token));
}

function productMatchesFamily(product) {
  return (
    !familyDropdown.value ||
    normalizeText(product.family) === familyDropdown.value
  );
}

function updateResultCount() {
  searchCount.textContent = `${visibleResultCount} matching product${
    visibleResultCount === 1 ? "" : "s"
  } loaded.`;
}

function createProductCard(product) {
  const column = document.createElement("div");
  column.className = "col";

  const card = document.createElement("section");
  card.className = "card h-100 product-card";

  if (product.image) {
    const image = document.createElement("img");
    image.className = "card-img-top";
    image.src = product.image;
    image.alt = product.name;
    image.loading = "lazy";
    image.decoding = "async";
    card.append(image);
  }

  const body = document.createElement("div");
  body.className = "card-body d-flex flex-column";

  const title = document.createElement("h5");
  title.className = "card-title";
  title.textContent = product.name;

  const brand = document.createElement("p");
  brand.className = "card-subtitle fg-3";
  brand.textContent = product.brand;

  const description = document.createElement("p");
  description.className = "card-text";
  description.textContent = product.description;

  const link = document.createElement("a");
  link.className = "btn-solid theme-primary mt-auto";
  link.href = `product.html?product=${encodeURIComponent(product.icecatId)}`;
  link.textContent = "Go to product";

  body.append(title, brand);
  if (product.family) {
    const family = document.createElement("p");
    family.className = "card-subtitle fg-3";
    family.textContent = `Family: ${product.family}`;
    body.append(family);
  }
  if (product.category) {
    const category = document.createElement("p");
    category.className = "card-subtitle fg-3";
    category.textContent = `Category: ${product.category}`;
    body.append(category);
  }
  body.append(description, link);
  card.append(body);
  column.append(card);
  return column;
}

function appendProduct(product) {
  results.append(createProductCard(product));
  visibleResultCount += 1;
  updateResultCount();
}

function renderLoadedBrandProducts() {
  results.replaceChildren();
  visibleResultCount = 0;
  for (const product of loadedBrandProducts) {
    if (
      productMatchesQuery(product, activeSearchTokens) &&
      productMatchesFamily(product)
    ) {
      appendProduct(product);
    }
  }
}

async function runSearch() {
  const searchId = ++activeSearchId;
  const selectedBrand = brandDropdown.value;
  activeSearchTokens = tokenizeQuery(searchInput.value);
  loadedBrandProducts = [];
  visibleResultCount = 0;
  results.replaceChildren();
  updateResultCount();

  if (!selectedBrand && activeSearchTokens.length === 0) {
    searchStatus.textContent = "Enter search words or select a company to search.";
    return;
  }

  searchStatus.textContent = `Searching ${productIds.length} Icecat products...`;
  let skippedNotFound = 0;

  try {
    for (const [index, productId] of productIds.entries()) {
      if (searchId !== activeSearchId) return;
      searchStatus.textContent =
        `Checking product ${index + 1} of ${productIds.length}...` +
        (skippedNotFound ? ` (${skippedNotFound} missing products skipped)` : "");

      let data;
      try {
        data = await fetchIcecatProduct(productId);
      } catch (error) {
        if (searchId !== activeSearchId) return;
        if (error instanceof Error && error.status === 404) {
          skippedNotFound += 1;
          continue;
        }
        throw error;
      }
      if (searchId !== activeSearchId) return;

      const generalInfo = data.data.GeneralInfo;
      const brand = getIcecatText(generalInfo.Brand);
      if (selectedBrand && normalizeText(brand) !== normalizeText(selectedBrand)) {
        continue;
      }

      const family = getIcecatText(generalInfo.ProductFamily);
      const category = getIcecatText(generalInfo.Category?.Name);
      const product = {
        icecatId: generalInfo.IcecatId ?? generalInfo.IcecatID ?? productId,
        name: getIcecatText(generalInfo.ProductName) || `Product ${productId}`,
        brand,
        family,
        category,
        description: getIcecatText(generalInfo.Description?.MiddleDesc),
        image: data.data.Gallery?.[0]?.Pic || data.data.Image?.HighPic || "",
      };
      product.searchText = normalizeText(
        [
          product.name,
          product.brand,
          product.family,
          product.category,
          generalInfo.BrandPartCode,
          product.description,
        ].join(" ")
      );

      if (selectedBrand) {
        loadedBrandProducts.push(product);
        addFamilyOption(family);
      }

      if (
        productMatchesQuery(product, activeSearchTokens) &&
        productMatchesFamily(product)
      ) {
        appendProduct(product);
      }
    }

    if (searchId === activeSearchId) {
      searchStatus.textContent =
        `Finished checking ${productIds.length} Icecat products. ` +
        `${skippedNotFound} missing products (404) skipped.`;
    }
  } catch (error) {
    if (searchId === activeSearchId) {
      searchStatus.textContent = `Search failed: ${
        error instanceof Error ? error.message : String(error)
      }`;
      console.error(error);
    }
  }
}

searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void runSearch();
});

brandDropdown.addEventListener("change", () => {
  resetFamilies(brandDropdown.value);
  void runSearch();
});

familyDropdown.addEventListener("change", renderLoadedBrandProducts);

resetFamilies("");
