
import "./config.js"
import {
  fetchIcecatProduct,
  isIcecatProductUnavailable,
  rpc,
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

const popularProducts = [];
const output = document.getElementById("popular-products");
const progress = document.getElementById("popular-progress");
const previousButton = document.getElementById("popular-previous");
const nextButton = document.getElementById("popular-next");
const pageLabel = document.getElementById("popular-page");
const productsPerPage = 6;
const renderedCards = new Map();
let currentPage = 0;

function insertPopularProduct(product) {
  const index = popularProducts.findIndex(
    (current) => current.popularity < product.popularity
  );

  if (index === -1) {
    if (popularProducts.length === 30) return false;
    popularProducts.push(product);
  } else {
    popularProducts.splice(index, 0, product);
  }

  if (popularProducts.length > 30) popularProducts.pop();
  return true;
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
  } else {
    const placeholder = document.createElement("div");
    placeholder.className = "product-card-image-placeholder";
    placeholder.textContent = "No image available";
    card.append(placeholder);
  }

  const body = document.createElement("div");
  body.className = "card-body d-flex flex-column";

  const rank = document.createElement("p");
  rank.className = "product-popularity";
  rank.textContent = `Popularity: ${product.popularity}`;

  const title = document.createElement("h2");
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

  body.append(rank, title, brand, description, link);
  card.append(body);
  column.append(card);
  return column;
}

function renderPopularProducts() {
  const currentIds = new Set(popularProducts.map((product) => product.icecatId));

  for (const [icecatId, card] of renderedCards) {
    if (!currentIds.has(icecatId)) {
      renderedCards.delete(icecatId);
    }
  }

  for (const [index, product] of popularProducts.entries()) {
    let card = renderedCards.get(product.icecatId);
    if (!card) {
      card = createProductCard(product);
      renderedCards.set(product.icecatId, card);
    }

    card.querySelector(".product-popularity").textContent =
      `#${index + 1} - Popularity: ${product.popularity}`;
  }

  const pageCount = Math.max(1, Math.ceil(popularProducts.length / productsPerPage));
  currentPage = Math.min(currentPage, pageCount - 1);
  const firstProduct = currentPage * productsPerPage;
  const visibleCards = popularProducts
    .slice(firstProduct, firstProduct + productsPerPage)
    .map((product) => renderedCards.get(product.icecatId));

  output.replaceChildren(...visibleCards);
  previousButton.disabled = currentPage === 0;
  nextButton.disabled = currentPage >= pageCount - 1;
  pageLabel.textContent = `Page ${currentPage + 1} of ${pageCount}`;
}

previousButton.addEventListener("click", () => {
  if (currentPage > 0) {
    currentPage -= 1;
    renderPopularProducts();
  }
});

nextButton.addEventListener("click", () => {
  const pageCount = Math.max(1, Math.ceil(popularProducts.length / productsPerPage));
  if (currentPage < pageCount - 1) {
    currentPage += 1;
    renderPopularProducts();
  }
});

const productsXml = await fetchXml("/daily-index.xml.gz", "Products");
const productIds = [
  ...productsXml.matchAll(/Product_ID="(.*?)" Updated=/g),
].map((match) => match[1]);
let skippedUnavailable = 0;

for (const [index, productId] of productIds.entries()) {
  progress.textContent = `Checking product ${index + 1} of ${productIds.length}...`;
  let data;
  try {
    data = await fetchIcecatProduct(productId);
  } catch (error) {
    if (!isIcecatProductUnavailable(error)) throw error;
    skippedUnavailable += 1;
    continue;
  }

  const generalInfo = data.data.GeneralInfo;
  const gtinValue = generalInfo.GTIN;
  const gtinCandidate = (Array.isArray(gtinValue) ? gtinValue : [gtinValue])
    .find((value) => value != null && String(value).trim() !== "");
  const gtin = gtinCandidate == null ? "" : String(gtinCandidate).trim();
  console.log("Testing "+productId )
  if (!gtin) {
    console.warn(`Skipping product ${productId}: no GTIN`);
    continue;
  }

  const analyticsResponse = await rpc("tools/call", {
    name: "product_analytics",
    arguments: { gtin },
  });

  if (analyticsResponse.error || analyticsResponse.result?.isError) {
    console.log("Probing failed...")
  }

  const rawPopularity =
    analyticsResponse.result?.structuredContent?.popularity;
  const popularity = Number(rawPopularity);
  if (
    rawPopularity === undefined ||
    rawPopularity === null ||
    rawPopularity === "" ||
    !Number.isFinite(popularity)
  ) {
    throw new Error(`Invalid popularity score for product ${productId}`);
  }

  const icecatId = generalInfo.IcecatID ?? generalInfo.IcecatId ?? productId;
  const changed = insertPopularProduct({
    icecatId,
    name: generalInfo.ProductName || `Product ${productId}`,
    brand: generalInfo.Brand || "",
    description: generalInfo.Description?.MiddleDesc || "",
    image: data.data.Gallery?.[0]?.Pic || data.data.Image?.HighPic || "",
    popularity,
  });

  if (changed) renderPopularProducts();
}

progress.textContent =
  `Finished checking ${productIds.length} products. Showing the top ${popularProducts.length}; ` +
  `${skippedUnavailable} unavailable products skipped.`;
