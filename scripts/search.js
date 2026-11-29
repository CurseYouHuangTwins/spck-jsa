import {MAIN_API_KEY} from "./config.js"; // required for bootstrap
const workerUrl = "https://snowy-pine-57a7.hung027558.workers.dev";
const response_suppliers = await fetch(`${workerUrl}/suppliers.xml.gz`);

if (!response_suppliers.ok) {
  throw new Error(`Supplier list request failed: ${response_suppliers.status} ${response_suppliers.statusText}`);
}

if (!response_suppliers.body) {
  throw new Error("Supplier list response has no body");
}

// Start of gzip XML parsing

const compressedBytes = new Uint8Array(await response_suppliers.arrayBuffer());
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
      `Could not decode gzip member at byte ${memberStart}: ${String(lastError)}`
    );
  }

  for (const chunk of memberChunks) {
    xmlChunks.push(decoder.decode(chunk, { stream: true }));
  }
  memberStart = memberEnd;
}

const xmlText = xmlChunks.join("") + decoder.decode();
if (!xmlText) {
  throw new Error("The decompressed index is empty");
}

// End of gzip XML parsing

console.log("Supplier list XML:");
console.log(xmlText);
