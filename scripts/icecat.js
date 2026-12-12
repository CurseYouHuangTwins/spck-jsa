import { ICECAT_PROXY_URL } from "./config.js";

export class IcecatProductUnavailableError extends Error {
  constructor(icecatId, message) {
    super(`Icecat product ${icecatId} is unavailable: ${message}`);
    this.name = "IcecatProductUnavailableError";
    this.status = 404;
    this.icecatId = icecatId;
  }
}

export function isIcecatProductUnavailable(error) {
  return (
    error instanceof IcecatProductUnavailableError ||
    (error instanceof Error && error.status === 404)
  );
}

export async function fetchIcecatProduct(icecatId) {
  const url = new URL(ICECAT_PROXY_URL, window.location.origin);
  url.searchParams.set("icecat_id", icecatId);
  const response = await fetch(url);

  const responseText = await response.text();
  let data;
  if (responseText) {
    try {
      data = JSON.parse(responseText);
    } catch (error) {
      if (response.ok) {
        throw new Error(`Icecat returned invalid JSON: ${String(error)}`);
      }
    }
  }

  const apiCode = Number(data?.Code ?? data?.code);
  const apiMessage =
    data?.Message ?? data?.message ?? data?.Error ?? data?.error;
  if (response.status === 404 || apiCode === 404) {
    throw new IcecatProductUnavailableError(
      icecatId,
      String(apiMessage || response.statusText || "Not found")
    );
  }

  if (!response.ok) {
    throw new Error(
      `Icecat request failed (${response.status})${
        apiMessage ? `: ${String(apiMessage)}` : ""
      }`
    );
  }

  if (data?.Error || data?.error) {
    throw new Error(
      `Icecat request failed: ${String(apiMessage || "unknown API error")}`
    );
  }
  if (!data || typeof data !== "object") {
    throw new Error("Icecat returned an empty or invalid product response");
  }

  return data;
}

export async function fetchIcecatCatalogSearch({
  query = "",
  brand = "",
  category = "",
  page = 0,
  format = "html",
} = {}) {
  const url = new URL(ICECAT_PROXY_URL);
  url.pathname = "/api/catalog-search";
  const params = new URLSearchParams({
    q: query,
    page: String(page),
    format,
  });
  if (brand) params.set("brand", brand);
  if (category) params.set("category", category);
  url.search = params.toString();

  const response = await fetch(url, { method: "GET" });
  const text = await response.text();
  const contentType = response.headers.get("content-type") || "";

  if (!response.ok) {
    let message = `Icecat catalog search failed (${response.status})`;
    try {
      const parsed = text ? JSON.parse(text) : null;
      if (parsed?.error) message = parsed.error;
    } catch {
      // Keep status message for non-JSON error responses.
    }
    const err = new Error(message);
    err.status = response.status;
    throw err;
  }

  return {
    html: contentType.includes("text/html") ? text : "",
    json: contentType.includes("application/json") && text ? JSON.parse(text) : null,
  };
}

export async function rpc(method, params, id = Date.now()) {
  const res = await fetch(ICECAT_PROXY_URL.slice(0, -4) + "mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-03-26",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });

  const type = res.headers.get("content-type") || "";
  if (type.includes("text/event-stream")) {
    const text = await res.text();
    const lines = text.split("\n").filter((l) => l.startsWith("data:"));
    return JSON.parse(lines[lines.length - 1].slice(5).trim());
  }
  return res.json();
}
