import "./config.js";
import { WORKER_ORIGIN } from "./config.js";
import {
  fetchIcecatCatalogSearch,
  fetchIcecatProduct,
  isIcecatProductUnavailable,
} from "./icecat.js";

const RESTRICTED_IMAGE_PATHS = [
  "/dist/bf5b29be20491922b906.jpg",
  "https://icecat.biz/dist/bf5b29be20491922b906.jpg",
];
const PAGE_SIZE = 18;

const params = new URLSearchParams(window.location.search);
const initialQuery = params.get("q") || params.get("search") || "";
const initialPage = Number(params.get("page") || "0");
if (!Number.isSafeInteger(initialPage) || initialPage < 0 || initialPage > 10000) {
  throw new Error("Search page must be a valid non-negative integer");
}

const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-input");
const brandDropdown = document.getElementById("brandDropdown");
const categoryDropdown = document.getElementById("categoryDropdown");
const sortDropdown = document.getElementById("sortDropdown");
const resetFiltersBtn = document.getElementById("reset-filters");
const rawCardsBuffer = document.getElementById("icecat-raw-cards-container");
const results = document.getElementById("results");
const searchStatus = document.getElementById("search-status");
const searchCount = document.getElementById("search-count");
const previousPage = document.getElementById("prev");
const currentPage = document.getElementById("cur");
const nextPage = document.getElementById("next");

searchInput.value = initialQuery;

let activeSearchId = 0;
let currentSearchPage = initialPage;
let totalPages = 1;
let currentDisplayProducts = [];

let cachedCatalogPromise = null;
const enrichedProductCache = new Map();
const knownBrands = new Set();
const knownCategories = new Map(); // categoryKey -> label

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

function decodeXmlEntities(text) {
  return String(text ?? "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&apos;", "'");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isRestrictedIcecatImage(src) {
  if (!src) return false;
  const trimmed = String(src).trim();
  const lower = trimmed.toLowerCase();
  if (
    RESTRICTED_IMAGE_PATHS.some(
      (restricted) => lower === restricted || lower.endsWith(restricted) || lower.includes("bf5b29be20491922b906.jpg")
    )
  ) {
    return true;
  }
  try {
    const parsedPath = new URL(trimmed, "https://icecat.biz").pathname.toLowerCase();
    return parsedPath === "/dist/bf5b29be20491922b906.jpg";
  } catch {
    return false;
  }
}

function resolveIcecatUrl(url) {
  if (!url) return "";
  const trimmed = String(url).trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (trimmed.startsWith("/")) return `https://icecat.biz${trimmed}`;
  return trimmed;
}

function extractIcecatIdFromHref(href) {
  if (!href) return "";
  const match = String(href).match(/-(\d+)\.html(?:$|[?#])/i);
  return match ? match[1] : "";
}

/**
 * Places raw HTML into the invisible staging container (#icecat-raw-cards-container)
 * without stripping <br> tags, actual \n line breaks, or class underscores, then
 * extracts raw/grid Icecat search cards and discards any Full Icecat restricted cards
 * containing /dist/bf5b29be20491922b906.jpg.
 */
export function extractSearchCardsFromHtml(htmlString) {
  rawCardsBuffer.innerHTML = htmlString;

  const rawCards = [
    ...rawCardsBuffer.querySelectorAll(
      [
        ".src-routes-search-product-item-raw-style__mainPart--3CHo0",
        '[class*="src-routes-search-product-item-raw-style__mainPart"]',
        ".src-routes-search-product-item-grid-style__productItem--xhjWQ",
        '[class*="src-routes-search-product-item-grid-style__productItem"]',
      ].join(", ")
    ),
  ];

  // Deduplicate in case a wrapper and nested element both match
  const uniqueCards = rawCards.filter(
    (card, index) => rawCards.indexOf(card) === index
  );

  const extracted = [];
  let discardedRestricted = 0;

  for (const card of uniqueCards) {
    const images = [...card.querySelectorAll("img")];
    const hasRestrictedImage = images.some((img) => {
      const rawSrc = img.getAttribute("src") || "";
      return isRestrictedIcecatImage(rawSrc) || isRestrictedIcecatImage(img.src);
    });

    if (hasRestrictedImage) {
      discardedRestricted += 1;
      continue;
    }

    const isGridCard =
      card.classList.contains("src-routes-search-product-item-grid-style__productItem--xhjWQ") ||
      [...card.classList].some((cls) => cls.includes("product-item-grid-style__productItem"));

    const titleLink = isGridCard
      ? card.querySelector(
          '.src-routes-search-product-item-grid-style__title--mUSu9, [class*="grid-style__title"]'
        )
      : card.querySelector(
          '.src-routes-search-product-item-raw-style__descriptionTitle--a0Zsv, [class*="descriptionTitle"]'
        );

    const productLink =
      titleLink ||
      card.querySelector(
        '.src-routes-search-components-product-image-style__productImage--LIOft, [class*="productImage"], a[href*="/p/"]'
      );

    const href = productLink?.getAttribute("href") || "";
    const icecatId =
      card.getAttribute("data-icecat-id") || extractIcecatIdFromHref(href);
    if (!icecatId) continue;

    const productImg =
      card.querySelector(
        '.src-routes-search-components-product-image-style__productImage--LIOft img, [class*="productImage"] img'
      ) || images.find((img) => !String(img.getAttribute("src") || "").includes("9b5f842ce4e72f360ad5.png"));
    const rawImgSrc = productImg?.getAttribute("src") || "";
    const image = isRestrictedIcecatImage(rawImgSrc) ? "" : resolveIcecatUrl(rawImgSrc);

    const sponsorEl = isGridCard
      ? card.querySelector(
          '.src-routes-search-product-item-grid-style__sponsor--L1PEF, [class*="grid-style__sponsor"]'
        )
      : card.querySelector(
          '.src-routes-search-product-item-raw-style__sponsor--WuCZa, [class*="raw-style__sponsor"]'
        );
    let brand = "";
    if (sponsorEl) {
      for (const node of sponsorEl.childNodes) {
        if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
          brand = node.textContent.trim();
          break;
        }
      }
    }

    const codeEl = isGridCard
      ? card.querySelector(
          '.src-routes-search-product-item-grid-style__code--w7291, [class*="grid-style__code"]'
        )
      : card.querySelector(
          '.src-routes-search-product-item-raw-style__code--oMiv2, [class*="raw-style__code"]'
        );
    const code = (codeEl?.textContent || "").replace(/^Product code:\s*/i, "").trim();

    const descEl = isGridCard
      ? card.querySelector("p")
      : card.querySelector(
          '.src-routes-search-product-item-raw-style__descriptionText--wkkse, [class*="descriptionText"]'
        );

    let descriptionHtml = "";
    if (descEl) {
      const clone = descEl.cloneNode(true);
      clone.querySelectorAll("a").forEach((el) => {
        if (
          el.getAttribute("data-analytics-id") === "search.product.more" ||
          el.textContent.trim().toLowerCase() === "more"
        ) {
          el.remove();
        }
      });
      // Preserve <br> tags and actual \n newlines
      descriptionHtml = clone.innerHTML;
    }

    const name =
      (titleLink?.textContent || "").trim() ||
      (productImg?.getAttribute("title") || "").trim() ||
      `Product ${icecatId}`;

    const category = (card.getAttribute("data-category") || "").trim();
    const categoryId = (card.getAttribute("data-category-id") || "").trim();

    extracted.push({
      icecatId,
      name,
      brand,
      code,
      category,
      categoryId,
      descriptionHtml,
      image,
      href: resolveIcecatUrl(href),
      views: Number(card.getAttribute("data-views") || 0) || 0,
    });
  }

  return { products: extracted, discardedRestricted };
}

function appendDescriptionWithLineBreaks(container, descriptionHtml) {
  if (!descriptionHtml) {
    container.textContent = "Open technical datasheet for full product specifications.";
    return;
  }
  // Preserve <br> tags and literal \n newlines safely without innerHTML injection
  const normalized = String(descriptionHtml).replace(/<br\s*\/?>/gi, "\n");
  const temp = document.createElement("div");
  temp.innerHTML = normalized;
  const plainWithNewlines = temp.textContent ?? "";
  const lines = plainWithNewlines.split("\n");
  lines.forEach((line, index) => {
    if (index > 0) container.append(document.createElement("br"));
    container.append(document.createTextNode(line));
  });
}

function addBrandOption(brand) {
  const trimmed = String(brand || "").trim();
  const norm = normalizeText(trimmed);
  if (!norm || knownBrands.has(norm)) return;
  knownBrands.add(norm);

  const selected = brandDropdown.value;
  const options = [...brandDropdown.options].slice(1);
  const opt = document.createElement("option");
  opt.value = trimmed;
  opt.textContent = trimmed;
  options.push(opt);
  options.sort((a, b) => a.textContent.localeCompare(b.textContent));
  brandDropdown.replaceChildren(brandDropdown.options[0], ...options);
  brandDropdown.value = selected;
}

function addCategoryOption(categoryKey, categoryLabel) {
  const key = String(categoryKey || "").trim();
  const label = String(categoryLabel || "").trim();
  if (!key || !label) return;
  const existing = knownCategories.get(key);
  if (existing === label) return;
  knownCategories.set(key, label);

  const selected = categoryDropdown.value;
  const options = [...knownCategories.entries()]
    .map(([val, text]) => {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = text;
      return opt;
    })
    .sort((a, b) => a.textContent.localeCompare(b.textContent));

  categoryDropdown.replaceChildren(categoryDropdown.options[0], ...options);
  categoryDropdown.value = selected;
}

function createProductCard(product) {
  const column = document.createElement("div");
  column.className = "col";

  const card = document.createElement("section");
  card.className = "card h-100 product-card";

  if (product.image && !isRestrictedIcecatImage(product.image)) {
    const image = document.createElement("img");
    image.className = "card-img-top";
    image.src = product.image;
    image.alt = product.name;
    image.loading = "lazy";
    image.decoding = "async";
    image.addEventListener("error", () => {
      const placeholder = document.createElement("div");
      placeholder.className = "product-card-image-placeholder";
      placeholder.textContent = "Product image unavailable";
      image.replaceWith(placeholder);
    });
    card.append(image);
  } else {
    const placeholder = document.createElement("div");
    placeholder.className = "product-card-image-placeholder";
    placeholder.textContent = "Product image unavailable";
    card.append(placeholder);
  }

  const body = document.createElement("div");
  body.className = "card-body d-flex flex-column";

  const metaRow = document.createElement("div");
  metaRow.className = "ti-card-meta-row";
  if (product.brand) {
    const brandChip = document.createElement("span");
    brandChip.className = "ti-card-chip";
    brandChip.textContent = product.brand;
    metaRow.append(brandChip);
  }
  const catLabel = product.category || (product.categoryId ? `Category #${product.categoryId}` : "");
  if (catLabel) {
    const catChip = document.createElement("span");
    catChip.className = "ti-card-chip";
    catChip.textContent = catLabel;
    metaRow.append(catChip);
  }

  const title = document.createElement("h3");
  title.className = "card-title";
  title.textContent = product.name;

  const codeLine = document.createElement("p");
  codeLine.className = "card-subtitle fg-3";
  codeLine.textContent = product.code ? `MPN: ${product.code}` : `Icecat ID: ${product.icecatId}`;

  const description = document.createElement("p");
  description.className = "card-text";
  appendDescriptionWithLineBreaks(description, product.descriptionHtml);

  const link = document.createElement("a");
  link.className = "btn-solid theme-primary mt-auto";
  link.href = `product.html?product=${encodeURIComponent(product.icecatId)}`;
  link.textContent = "View datasheet";

  body.append(metaRow, title, codeLine, description, link);
  card.append(body);
  column.append(card);
  return column;
}

function sortProductsByBrandOrCategory(products) {
  const mode = sortDropdown.value;
  const copy = [...products];
  if (mode === "brand-asc") {
    copy.sort((a, b) => (a.brand || "").localeCompare(b.brand || "") || a.name.localeCompare(b.name));
  } else if (mode === "brand-desc") {
    copy.sort((a, b) => (b.brand || "").localeCompare(a.brand || "") || a.name.localeCompare(b.name));
  } else if (mode === "category-asc") {
    copy.sort(
      (a, b) =>
        (a.category || a.categoryId || "").localeCompare(b.category || b.categoryId || "") ||
        a.name.localeCompare(b.name)
    );
  } else if (mode === "category-desc") {
    copy.sort(
      (a, b) =>
        (b.category || b.categoryId || "").localeCompare(a.category || a.categoryId || "") ||
        a.name.localeCompare(b.name)
    );
  }
  return copy;
}

function productMatchesFilters(product) {
  const tokens = tokenizeQuery(searchInput.value);
  if (tokens.length > 0) {
    const haystack = normalizeText(
      [
        product.name,
        product.brand,
        product.category,
        product.code,
        product.icecatId,
        product.descriptionHtml,
      ].join(" ")
    );
    if (!tokens.every((token) => haystack.includes(token))) return false;
  }

  const selectedBrand = normalizeText(brandDropdown.value);
  if (selectedBrand && normalizeText(product.brand) !== selectedBrand) {
    return false;
  }

  const selectedCategory = categoryDropdown.value;
  if (selectedCategory) {
    const matchesKey =
      product.categoryId === selectedCategory ||
      normalizeText(product.category) === normalizeText(selectedCategory);
    if (!matchesKey) return false;
  }

  return true;
}

function renderProducts(products, totalCountLabel) {
  const filtered = sortProductsByBrandOrCategory(products.filter(productMatchesFilters));
  currentDisplayProducts = filtered;
  results.replaceChildren();

  if (filtered.length === 0) {
    const empty = document.createElement("p");
    empty.className = "search-empty-state";
    empty.textContent = "No accessible Open Icecat products matched your current search or brand/category filters.";
    results.append(empty);
  } else {
    results.append(...filtered.map(createProductCard));
  }

  searchCount.textContent =
    totalCountLabel ||
    `${filtered.length} product${filtered.length === 1 ? "" : "s"} shown.`;
  currentPage.textContent = `Page ${currentSearchPage + 1} of ${Math.max(1, totalPages)}`;
  previousPage.disabled = currentSearchPage <= 0;
  nextPage.disabled = currentSearchPage >= totalPages - 1;
}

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

async function fetchGzipXml(path, label) {
  const response = await fetch(`${WORKER_ORIGIN}${path}`);
  if (!response.ok) {
    throw new Error(`${label} request failed (${response.status})`);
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
    for (const candidateEnd of possibleEnds) {
      try {
        memberChunks = await decompressGzipMember(
          compressedBytes.subarray(memberStart, candidateEnd)
        );
        memberEnd = candidateEnd;
        break;
      } catch {
        // Try next gzip member boundary.
      }
    }
    if (!memberChunks || memberEnd === undefined) {
      throw new Error(`Could not decode ${label} gzip stream.`);
    }
    for (const chunk of memberChunks) {
      xmlChunks.push(decoder.decode(chunk, { stream: true }));
    }
    memberStart = memberEnd;
  }
  return xmlChunks.join("") + decoder.decode();
}

function parseXmlAttr(tag, attrName) {
  const regex = new RegExp(`${attrName}="([^"]*)"`, "i");
  const match = tag.match(regex);
  return match ? decodeXmlEntities(match[1]) : "";
}

async function loadLocalOpenCatalogIndex() {
  if (cachedCatalogPromise) return cachedCatalogPromise;
  cachedCatalogPromise = (async () => {
    const [productsXml, suppliersXml] = await Promise.all([
      fetchGzipXml("/daily-index.xml.gz", "Product index"),
      fetchGzipXml("/suppliers.xml.gz", "Supplier list"),
    ]);

    const suppliersById = new Map();
    for (const match of suppliersXml.matchAll(/<Supplier\s+[^>]*>/g)) {
      const tag = match[0];
      const id = parseXmlAttr(tag, "ID");
      const name = parseXmlAttr(tag, "Name");
      if (id && name) {
        suppliersById.set(id, name);
      }
    }

    const items = [];
    const seenIds = new Set();
    for (const match of productsXml.matchAll(/<file\s+[^>]*>/g)) {
      const tag = match[0];
      const icecatId = parseXmlAttr(tag, "Product_ID");
      if (!icecatId || seenIds.has(icecatId)) continue;
      seenIds.add(icecatId);

      const highPic = parseXmlAttr(tag, "HighPic");
      if (isRestrictedIcecatImage(highPic)) continue;

      const supplierId = parseXmlAttr(tag, "Supplier_id");
      const brand = suppliersById.get(supplierId) || "";
      const categoryId = parseXmlAttr(tag, "Catid");
      const name = parseXmlAttr(tag, "Model_Name") || `Product ${icecatId}`;
      const code = parseXmlAttr(tag, "Prod_ID");
      const views = Number(parseXmlAttr(tag, "Product_View")) || 0;

      if (brand) addBrandOption(brand);
      if (categoryId) addCategoryOption(categoryId, `Category #${categoryId}`);

      items.push({
        icecatId,
        name,
        brand,
        code,
        category: "",
        categoryId,
        image: highPic,
        views,
        descriptionHtml: "",
      });
    }

    // Default ranking by Product_View descending so most relevant items appear first
    items.sort((a, b) => b.views - a.views);
    return items;
  })();
  return cachedCatalogPromise;
}

function buildIcecatCardHtmlFromIndex(items) {
  return items
    .map((item) => {
      const href = `/en/p/${encodeURIComponent(item.brand || "brand")}/${encodeURIComponent(item.code || item.icecatId)}/product-${item.icecatId}.html`;
      const imgSrc = item.image || "/dist/bf5b29be20491922b906.jpg";
      return `<div class="src-routes-search-product-item-raw-style__mainPart--3CHo0" data-icecat-id="${escapeHtml(item.icecatId)}" data-category="${escapeHtml(item.category)}" data-category-id="${escapeHtml(item.categoryId)}" data-views="${escapeHtml(item.views)}">
  <div class="src-routes-search-product-item-raw-style__containerImages--dNYGr">
    <div class="src-routes-search-product-item-raw-style__sponsor--WuCZa">${escapeHtml(item.brand)}</div>
    <a href="${escapeHtml(href)}" class="src-routes-search-components-product-image-style__productImage--LIOft"><img width="62" height="62" title="${escapeHtml(item.name)}" src="${escapeHtml(imgSrc)}" alt="product image"></a>
  </div>
  <div class="src-routes-search-product-item-raw-style__containerText--ldELF">
    <div class="src-routes-search-product-item-raw-style__description--XG6Pc">
      <div class="src-routes-search-product-item-raw-style__titleContainer--F3LKg">
        <a class="src-routes-search-product-item-raw-style__descriptionTitle--a0Zsv" href="${escapeHtml(href)}">${escapeHtml(item.name)}</a>
        <div class="src-routes-search-product-item-raw-style__codes--wqoHm"><span class="src-routes-search-product-item-raw-style__code--oMiv2">${escapeHtml(item.code)}</span></div>
      </div>
      <p class="src-routes-search-product-item-raw-style__descriptionText--wkkse">${escapeHtml(item.descriptionHtml || "").replace(/&lt;br\s*\/?&gt;/gi, "<br>")}<a href="${escapeHtml(href)}" data-analytics-id="search.product.more">More</a></p>
    </div>
  </div>
</div>`;
    })
    .join("\n");
}

async function enrichVisibleCards(cards, searchId) {
  let completed = 0;
  let nextIdx = 0;
  const workerCount = Math.min(6, cards.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIdx < cards.length) {
        if (searchId !== activeSearchId) return;
        const idx = nextIdx++;
        const card = cards[idx];
        const cached = enrichedProductCache.get(card.icecatId);
        if (cached) {
          cards[idx] = cached;
          if (cached.brand) addBrandOption(cached.brand);
          if (cached.categoryId && cached.category) {
            addCategoryOption(cached.categoryId, cached.category);
          } else if (cached.category) {
            addCategoryOption(cached.category, cached.category);
          }
          completed += 1;
          continue;
        }

        try {
          const data = await fetchIcecatProduct(card.icecatId);
          if (searchId !== activeSearchId) return;
          const info = data?.data?.GeneralInfo;
          if (info) {
            const categoryName = getIcecatText(info.Category?.Name) || card.category;
            const categoryId =
              getIcecatText(info.Category?.CategoryID ?? info.Category?.ID ?? info.CategoryID) ||
              card.categoryId;
            const brand = getIcecatText(info.Brand) || card.brand;
            const image = data.data.Gallery?.[0]?.Pic || data.data.Image?.HighPic || card.image;
            const enriched = {
              ...card,
              name: getIcecatText(info.ProductName) || getIcecatText(info.Title) || card.name,
              brand,
              code: getIcecatText(info.BrandPartCode) || card.code,
              category: categoryName,
              categoryId,
              image: isRestrictedIcecatImage(image) ? "" : image,
              descriptionHtml:
                getIcecatText(info.Description?.MiddleDesc) ||
                getIcecatText(info.Description?.ShortDesc) ||
                card.descriptionHtml,
            };
            enrichedProductCache.set(card.icecatId, enriched);
            cards[idx] = enriched;
            if (brand) addBrandOption(brand);
            if (categoryId && categoryName) {
              addCategoryOption(categoryId, categoryName);
            } else if (categoryName) {
              addCategoryOption(categoryName, categoryName);
            }
          }
        } catch (error) {
          if (!isIcecatProductUnavailable(error) && error?.status !== 403) {
            console.warn(`Enrichment skipped for ${card.icecatId}:`, error);
          }
        } finally {
          completed += 1;
          if (searchId === activeSearchId) {
            searchStatus.textContent = `Loading technical details (${completed} of ${cards.length})...`;
          }
        }
      }
    })
  );
}

async function runSearch(page = 0) {
  const searchId = ++activeSearchId;
  currentSearchPage = page;
  results.replaceChildren();
  previousPage.disabled = true;
  nextPage.disabled = true;
  currentPage.textContent = `Page ${page + 1}`;
  searchStatus.textContent = "Searching Open Icecat catalog...";
  searchCount.textContent = "Searching...";

  const query = searchInput.value.trim();
  const selectedBrand = brandDropdown.value;
  const selectedCategory = categoryDropdown.value;

  let usedRemoteGet = false;
  let discardedCount = 0;

  // 1. Try GET /api/catalog-search?format=html first
  try {
    const remote = await fetchIcecatCatalogSearch({
      query,
      brand: selectedBrand,
      category: selectedCategory,
      page,
      format: "html",
    });
    if (searchId !== activeSearchId) return;

    if (remote.html) {
      const { products, discardedRestricted } = extractSearchCardsFromHtml(remote.html);
      discardedCount = discardedRestricted;
      const matching = products.filter(productMatchesFilters);
      if (matching.length > 0) {
        usedRemoteGet = true;
        const metaEl = rawCardsBuffer.querySelector("[data-catalog-total]");
        const total = Number(metaEl?.getAttribute("data-catalog-total")) || matching.length;
        totalPages = Math.max(1, Math.ceil(total / 20));
        await enrichVisibleCards(matching, searchId);
        if (searchId !== activeSearchId) return;
        renderProducts(matching, `${matching.length} matching Open Icecat products on page ${page + 1}.`);
        searchStatus.textContent =
          `Loaded via GET catalog search.` +
          (discardedCount ? ` ${discardedCount} Full Icecat restricted card(s) discarded.` : "");
      }
    }
  } catch (error) {
    // Expected 404 when updated Worker isn't deployed yet -> fall back cleanly below
    if (error?.status !== 404) {
      console.warn("GET catalog search fallback triggered:", error);
    }
  }

  if (usedRemoteGet) return;

  // 2. Reliable Open Icecat GET index search (/daily-index.xml.gz + /suppliers.xml.gz)
  try {
    searchStatus.textContent = "Loading Open Icecat index & supplier directory...";
    const allItems = await loadLocalOpenCatalogIndex();
    if (searchId !== activeSearchId) return;

    const filteredAll = sortProductsByBrandOrCategory(
      allItems.filter((item) => {
        const cached = enrichedProductCache.get(item.icecatId);
        return productMatchesFilters(cached || item);
      })
    );

    totalPages = Math.max(1, Math.ceil(filteredAll.length / PAGE_SIZE));
    currentSearchPage = Math.min(page, totalPages - 1);
    const start = currentSearchPage * PAGE_SIZE;
    const pageSlice = filteredAll.slice(start, start + PAGE_SIZE);

    // Stage through the invisible div and run the exact same card extractor + restricted-image filter
    const stagedHtml = buildIcecatCardHtmlFromIndex(pageSlice);
    const { products: extractedCards, discardedRestricted } = extractSearchCardsFromHtml(stagedHtml);
    discardedCount += discardedRestricted;

    // Render initial batch immediately, then enrich with full category names & descriptions
    renderProducts(
      extractedCards,
      `${filteredAll.length.toLocaleString()} matching Open Icecat products found.`
    );

    await enrichVisibleCards(extractedCards, searchId);
    if (searchId !== activeSearchId) return;

    renderProducts(
      extractedCards,
      `${filteredAll.length.toLocaleString()} matching Open Icecat products found.`
    );
    searchStatus.textContent =
      `Showing ${extractedCards.length} Open Icecat results (page ${currentSearchPage + 1} of ${totalPages.toLocaleString()}).` +
      (discardedCount ? ` ${discardedCount} restricted card(s) discarded.` : "");
  } catch (error) {
    if (searchId === activeSearchId) {
      searchStatus.textContent = `Search failed: ${
        error instanceof Error ? error.message : String(error)
      }`;
      searchCount.textContent = "Search unavailable.";
    }
  }
}

searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void runSearch(0);
});

brandDropdown.addEventListener("change", () => {
  void runSearch(0);
});

categoryDropdown.addEventListener("change", () => {
  void runSearch(0);
});

sortDropdown.addEventListener("change", () => {
  if (currentDisplayProducts.length > 0) {
    void runSearch(0);
  }
});

resetFiltersBtn.addEventListener("click", () => {
  searchInput.value = "";
  brandDropdown.value = "";
  categoryDropdown.value = "";
  sortDropdown.value = "";
  void runSearch(0);
});

previousPage.addEventListener("click", () => {
  if (currentSearchPage > 0) void runSearch(currentSearchPage - 1);
});

nextPage.addEventListener("click", () => {
  if (currentSearchPage < totalPages - 1) void runSearch(currentSearchPage + 1);
});

void runSearch(initialPage);
