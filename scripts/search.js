import { MAIN_API_KEY } from "./config.js"; // required for bootstrap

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
  ...productsXml.matchAll(/Product_ID="(.*?)" Updated=/g),
].map((match) => match[1]);

console.log("Product IDs:", productIds);
const regex = /(?<!langid="[^"]{1,2}"\s)Name="(.*?)"\s[SU]/gs

const brands = [...suppliersXml.matchAll(regex)].map(match => match[1]);

console.log(brands);

const params = new URLSearchParams(window.location.search);
const sectionParam = params.get("section");
const brandSection = sectionParam === null ? 0 : Number(sectionParam);

if (!Number.isSafeInteger(brandSection) || brandSection < 0) {
    throw new Error("Section must be a non-negative integer");
}

document.getElementById("beginningBrand").innerHTML = brands[brandSection*100]
for (var i = brandSection*100+1; i < brandSection*100+100; i++) {
    document.getElementById("brandDropdown").innerHTML += `<option value=${i+1}>${brands[i]}</option>`
}
if (brandSection === 0) {
    document.getElementById("cur").setAttribute("href", "?section=1");
    document.getElementById("next").setAttribute("href", "?section=2");
    document.getElementById("prev").parentElement.classList.add("active");
} else {
    document.getElementById("prev").setAttribute("href", `?section=${brandSection-1}`);
    document.getElementById("cur").parentElement.classList.add("active");
    document.getElementById("cur").setAttribute("href", `?section=${brandSection}`);
    document.getElementById("next").setAttribute("href", `?section=${brandSection+1}`);
    document.getElementById("prev").innerHTML = `${brandSection-1}`
    document.getElementById("cur").innerHTML = brandSection
    document.getElementById("next").innerHTML = `${brandSection+1}`
}
const brandDropdown = document.getElementById("brandDropdown");

brandDropdown.addEventListener("change", (event) => {
  const selectedBrand =
    event.currentTarget.selectedOptions[0]?.textContent.trim();

    document.getElementById("results").innerHTML = ""
  console.log("Selected brand:", selectedBrand);
  
(async () => {
    for (const productId of productIds) {
      const response_product = await fetch("https://live.icecat.biz/api?lang=EN&icecat_id="+productId+"&UserName=Hung027558", {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer "+MAIN_API_KEY,
            // "api-token": MAIN_API_KEY, // Doesn't work
            // "content-token": CONTENT_API_KEY // Doesn't work
          },
        });
        const data_product = await response_product.json()
        console.log(`Processed product ID: ${productId}, Brand: ${data_product.data.GeneralInfo.Brand}`);
      if (data_product.data.GeneralInfo.Brand === selectedBrand) {
        document.getElementById("results").innerHTML += `<div class="col"><section class="card h-100 product-card">
        <img src="${data_product.data.Gallery[0].Pic}" class="card-img-top" alt="${data_product.data.GeneralInfo.ProductName}">
        <div class="card-body d-flex flex-column">
          <h5 class="card-title">${data_product.data.GeneralInfo.ProductName}</h5>
          <p class="card-subtitle fg-3">${data_product.data.GeneralInfo.Brand}</p>
          <p class="card-text">${data_product.data.GeneralInfo.Description.MiddleDesc}</p>
          <a href="product.html?product=${data_product.data.GeneralInfo.IcecatId}" class="btn-solid theme-primary mt-auto">Go to product</a>
        </div>
      </section></div>`
      console.log("Included")
      }
      
    }
  })();
  
});