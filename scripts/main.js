
import "./config.js"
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
