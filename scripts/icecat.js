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
  return error instanceof IcecatProductUnavailableError ||
    (error instanceof Error && error.status === 404);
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

export async function fetchIcecatFeaturePopularity(parameters) {
  const url = new URL(ICECAT_PROXY_URL);
  url.pathname = "/api/feature-popularity";
  url.search = new URLSearchParams(parameters).toString();
  const response = await fetch(url);
  if (!response.ok) {
    let message = `Icecat feature popularity request failed (${response.status})`;
    try {
      const body = await response.json();
      if (body.message) message = body.message;
      else if (body.error) message = body.error;
    } catch {
      // Keep the HTTP status message when the proxy returns a non-JSON error.
    }
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

const MCP_URL = "https://snowy-pine-57a7.hung027558.workers.dev/mcp";

export async function rpc(method, params, id = Date.now()) {
  const res = await fetch(ICECAT_PROXY_URL.slice(0, -4)+"mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-03-26",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });

  const type = res.headers.get("content-type") || "";
  if (type.includes("text/event-stream")) {
    // Take the last "data:" line from the event stream
    const text = await res.text();
    const lines = text.split("\n").filter(l => l.startsWith("data:"));
    return JSON.parse(lines[lines.length - 1].slice(5).trim());
  }
  return res.json();

}