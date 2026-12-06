import "./config.js";
import {
  fetchIcecatFeaturePopularity,
  fetchIcecatProduct,
  isIcecatProductUnavailable,
} from "./icecat.js";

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

  function formatIcecatDate(date) {
    const { year, month, day } = date;
    return [year, month, day].filter((part) => part > 0).join("-");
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
const featureCategory = document.getElementById("feature-category");
const featureCategoryId = document.getElementById("feature-category-id");
const featureSort = document.getElementById("feature-sort");
const featureLifecycle = document.getElementById("feature-lifecycle");
const featureSortOrder = document.getElementById("feature-sort-order");
const featureScoreMin = document.getElementById("feature-score-min");
const featureScoreMax = document.getElementById("feature-score-max");
const featurePerPage = document.getElementById("feature-per-page");
const loadPopularFeatures = document.getElementById("load-popular-features");
const featureStatus = document.getElementById("feature-status");
const featureResults = document.getElementById("feature-results");
const featurePreviousPage = document.getElementById("feature-prev");
const featureNextPage = document.getElementById("feature-next");
const featurePageLabel = document.getElementById("feature-page");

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
const knownCategories = new Map();
const brandIdsByName = new Map();
const featureNames = new Map();
const selectedFeatureIds = new Set();
let activeFeatureRequestId = 0;
let featurePage = 1;
let featureTotal = 0;

const initialQuery = params.get("q") || params.get("search") || "";
searchInput.value = initialQuery;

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

function getPositiveId(...values) {
  for (const value of values) {
    const candidate = getIcecatText(value);
    if (/^[1-9]\d*$/.test(candidate)) return candidate;
  }
  return "";
}

function getProductFeatureIds(data) {
  const featureIds = new Set();
  for (const group of data.data.FeaturesGroups || []) {
    for (const feature of group.Features || []) {
      const featureId = getPositiveId(
        feature.Feature?.ID,
        feature.Feature?.Id,
        feature.Feature?.FeatureID
      );
      if (!featureId) continue;
      featureIds.add(featureId);

      const name = getIcecatText(feature.Feature?.Name);
      if (name && !featureNames.has(featureId)) {
        featureNames.set(featureId, name);
      }
    }
  }
  return [...featureIds];
}

function addCategoryOption(categoryId, categoryName) {
  if (!categoryId || !categoryName || knownCategories.has(categoryId)) return;
  knownCategories.set(categoryId, categoryName);

  const selectedCategory = featureCategory.value;
  const options = [...featureCategory.options].slice(1);
  const option = document.createElement("option");
  option.value = categoryId;
  option.textContent = categoryName;
  options.push(option);
  options.sort((left, right) => left.textContent.localeCompare(right.textContent));

  const prompt = featureCategory.options[0];
  prompt.textContent = "Choose a product category";
  featureCategory.replaceChildren(prompt, ...options);
  featureCategory.value = selectedCategory;
  featureCategory.disabled = false;
  loadPopularFeatures.disabled = !getFeatureCategoryId();
}

function getFeatureCategoryId() {
  return featureCategoryId.value.trim() || featureCategory.value;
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

function productMatchesCategory(product) {
  const categoryId = getFeatureCategoryId();
  return !categoryId || product.categoryId === categoryId;
}

function productMatchesSelectedFeatures(product) {
  return [...selectedFeatureIds].every((featureId) =>
    product.featureIds.includes(featureId)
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
      productMatchesFamily(product) &&
      productMatchesCategory(product) &&
      productMatchesSelectedFeatures(product)
    ) {
      appendProduct(product);
    }
  }
}

function formatMetric(value, digits = 3) {
  return Number.isFinite(Number(value)) ? Number(value).toFixed(digits) : "n/a";
}

function lifecycleLabel(status) {
  return String(status || "unknown")
    .replace(/^LIFECYCLE_STATUS_/, "")
    .toLowerCase();
}

function renderFeaturePopularity(data) {
  featureResults.replaceChildren();
  const featureList = data.features?.items || [];
  featureTotal = data.pagination?.total ?? featureList.length;
  const pageSize = data.pagination?.perPage || Number(featurePerPage.value);
  const returnedPage = data.pagination?.page || featurePage;
  const lastPage = Math.max(1, Math.ceil(featureTotal / pageSize));
  featurePage = returnedPage;
  featurePageLabel.textContent = `Page ${returnedPage} of ${lastPage} (${featureTotal} features)`;
  featurePreviousPage.disabled = returnedPage <= 1;
  featureNextPage.disabled = returnedPage >= lastPage;

  if (featureList.length === 0) {
    const empty = document.createElement("p");
    empty.textContent = "No feature metrics were found for these filters.";
    featureResults.append(empty);
    return;
  }

  const list = document.createElement("div");
  list.className = "feature-popularity-list";
  for (const metric of featureList) {
    const id = String(metric.featureId);
    const row = document.createElement("article");
    row.className = "feature-popularity-item";

    const label = document.createElement("label");
    label.className = "feature-popularity-name";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = id;
    checkbox.checked = selectedFeatureIds.has(id);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selectedFeatureIds.add(id);
      else selectedFeatureIds.delete(id);
      renderLoadedBrandProducts();
    });
    const name = document.createElement("span");
    name.textContent = featureNames.get(id) || `Icecat feature ${id}`;
    label.append(checkbox, name);

    const details = document.createElement("p");
    const coverageDetails = [
      `product coverage ${formatMetric(metric.productCoverage * 100, 1)}%`,
    ];
    if (metric.brandCoverage != null) {
      coverageDetails.push(
        `brand coverage ${formatMetric(metric.brandCoverage * 100, 1)}%` +
          ` (${metric.brandsWithFeature} of ${metric.totalBrands} brands)`
      );
    }
    const fillDates =
      metric.firstFillDate && metric.lastFillDate
        ? ` · filled ${formatIcecatDate(metric.firstFillDate)} to ${formatIcecatDate(metric.lastFillDate)}`
        : "";
    details.textContent =
      `Score ${formatMetric(metric.score)} · TWP ${formatMetric(metric.twp)} · ` +
      `velocity ${formatMetric(metric.velocity)} · ${lifecycleLabel(metric.lifecycleStatus)} · ` +
      `${metric.productsWithFeature} of ${metric.totalProducts} products · ` +
      `${coverageDetails.join(" · ")}${fillDates}`;

    row.append(label, details);
    list.append(row);
  }
  featureResults.append(list);
}

async function loadFeaturePopularity(page = 1) {
  const categoryId = getFeatureCategoryId();
  if (!categoryId) {
    featureStatus.textContent = "Search products to discover a category first.";
    return;
  }

  const requestId = ++activeFeatureRequestId;
  featurePage = page;
  featureStatus.textContent = "Loading Icecat feature popularity...";
  loadPopularFeatures.disabled = true;

  try {
    const query = new URLSearchParams({
      categoryId,
      page: String(page),
      perPage: featurePerPage.value,
      sortBy: featureSort.value,
      sortOrder: featureSortOrder.value,
    });
    const brandId = brandIdsByName.get(normalizeText(brandDropdown.value));
    if (brandDropdown.value && brandId) query.set("brandId", brandId);

    const lifecycleStatuses = [...featureLifecycle.selectedOptions]
      .map((option) => option.value)
      .filter(Boolean);
    for (const status of lifecycleStatuses) {
      query.append("filter.lifecycleStatuses", status);
    }

    if (featureScoreMin.value !== "") {
      query.set("filter.score.min", featureScoreMin.value);
    }
    if (featureScoreMax.value !== "") {
      query.set("filter.score.max", featureScoreMax.value);
    }

    const data = await fetchIcecatFeaturePopularity(query);
    if (requestId !== activeFeatureRequestId) return;
    renderFeaturePopularity(data);
    const brandNote =
      brandDropdown.value && !brandId
        ? " Company-specific metrics unavailable because Icecat did not return this company's numeric ID; showing category-wide metrics."
        : "";
    featureStatus.textContent = `Updated ${data.features?.calculatedAt || "from the latest Icecat snapshot"}.${brandNote}`;
  } catch (error) {
    if (requestId === activeFeatureRequestId) {
      featureStatus.textContent = `Feature popularity failed: ${
        error instanceof Error ? error.message : String(error)
      }`;
      featureResults.replaceChildren();
      featurePageLabel.textContent = "";
      featurePreviousPage.disabled = true;
      featureNextPage.disabled = true;
    }
  } finally {
    if (requestId === activeFeatureRequestId) {
      loadPopularFeatures.disabled = !getFeatureCategoryId();
    }
  }
}

async function runSearch() {
  const searchId = ++activeSearchId;
  activeFeatureRequestId += 1;
  const selectedBrand = brandDropdown.value;
  activeSearchTokens = tokenizeQuery(searchInput.value);
  loadedBrandProducts = [];
  visibleResultCount = 0;
  knownCategories.clear();
  featureCategory.replaceChildren(
    new Option("Loading categories from Icecat products...", "")
  );
  featureCategory.disabled = true;
  loadPopularFeatures.disabled = !getFeatureCategoryId();
  selectedFeatureIds.clear();
  featureResults.replaceChildren();
  featurePageLabel.textContent = "";
  featurePreviousPage.disabled = true;
  featureNextPage.disabled = true;
  results.replaceChildren();
  updateResultCount();

  if (!selectedBrand && activeSearchTokens.length === 0) {
    searchStatus.textContent = "Enter search words or select a company to search.";
    return;
  }

  searchStatus.textContent = `Searching ${productIds.length} Icecat products...`;
  let skippedUnavailable = 0;

  try {
    for (const [index, productId] of productIds.entries()) {
      if (searchId !== activeSearchId) return;
      searchStatus.textContent =
        `Checking product ${index + 1} of ${productIds.length}...` +
        (skippedUnavailable
          ? ` (${skippedUnavailable} unavailable products skipped)`
          : "");

      let data;
      try {
        data = await fetchIcecatProduct(productId);
      } catch (error) {
        if (searchId !== activeSearchId) return;
        if (isIcecatProductUnavailable(error)) {
          skippedUnavailable += 1;
          continue;
        }
        throw error;
      }
      if (searchId !== activeSearchId) return;

      const generalInfo = data.data.GeneralInfo;
      const brand = getIcecatText(generalInfo.Brand);
      const categoryId = getPositiveId(
        generalInfo.Category?.ID,
        generalInfo.Category?.Id,
        generalInfo.Category?.CategoryID,
        generalInfo.CategoryID
      );
      const category = getIcecatText(generalInfo.Category?.Name);
      addCategoryOption(categoryId, category);

      const brandId = getPositiveId(
        generalInfo.BrandID,
        generalInfo.BrandId,
        generalInfo.BrandInfo?.ID,
        generalInfo.BrandInfo?.BrandID
      );
      if (brandId && brand) {
        brandIdsByName.set(normalizeText(brand), brandId);
      }

      if (selectedBrand && normalizeText(brand) !== normalizeText(selectedBrand)) {
        continue;
      }

      const family = getIcecatText(generalInfo.ProductFamily);
      const product = {
        icecatId: generalInfo.IcecatId ?? generalInfo.IcecatID ?? productId,
        name: getIcecatText(generalInfo.ProductName) || `Product ${productId}`,
        brand,
        family,
        category,
        categoryId,
        featureIds: getProductFeatureIds(data),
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

      if (productMatchesQuery(product, activeSearchTokens)) {
        loadedBrandProducts.push(product);
      }
      if (selectedBrand) {
        addFamilyOption(family);
      }

      if (
        productMatchesQuery(product, activeSearchTokens) &&
        productMatchesFamily(product) &&
        productMatchesCategory(product) &&
        productMatchesSelectedFeatures(product)
      ) {
        appendProduct(product);
      }
    }

    if (searchId === activeSearchId) {
      searchStatus.textContent =
        `Finished checking ${productIds.length} Icecat products. ` +
        `${skippedUnavailable} unavailable products skipped.`;
      if (initialQuery && searchInput.value === initialQuery) {
        searchStatus.textContent += " Results update as each product is checked.";
      }
      if (knownCategories.size === 0) {
        featureCategory.replaceChildren(
          new Option("No category IDs found in the loaded product data", "")
        );
        featureStatus.textContent =
          "Icecat product data did not include category IDs for feature-popularity lookups.";
      }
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

featureCategory.addEventListener("change", () => {
  featureCategoryId.value = featureCategory.value;
  selectedFeatureIds.clear();
  renderLoadedBrandProducts();
  void loadFeaturePopularity(1);
});

featureCategoryId.addEventListener("change", () => {
  selectedFeatureIds.clear();
  renderLoadedBrandProducts();
  void loadFeaturePopularity(1);
});

featureCategoryId.addEventListener("input", () => {
  loadPopularFeatures.disabled = !getFeatureCategoryId();
});

loadPopularFeatures.addEventListener("click", () => {
  void loadFeaturePopularity(1);
});

featurePreviousPage.addEventListener("click", () => {
  if (featurePage > 1) void loadFeaturePopularity(featurePage - 1);
});

featureNextPage.addEventListener("click", () => {
  if (featurePage * Number(featurePerPage.value) < featureTotal) {
    void loadFeaturePopularity(featurePage + 1);
  }
});

for (const control of [
  featureSort,
  featureLifecycle,
  featureSortOrder,
  featureScoreMin,
  featureScoreMax,
  featurePerPage,
]) {
  control.addEventListener("change", () => {
    featurePage = 1;
    if (featureCategory.value) void loadFeaturePopularity(1);
  });
}

resetFamilies("");
if (initialQuery) void runSearch();
