import { ICECAT_PROXY_URL } from "./config.js";

export async function fetchIcecatProduct(icecatId) {
  const url = new URL(ICECAT_PROXY_URL, window.location.origin);
  url.searchParams.set("icecat_id", icecatId);
  const response = await fetch(url);
  if (!response.ok) {
    const error = new Error(`Icecat request failed (${response.status})`);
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