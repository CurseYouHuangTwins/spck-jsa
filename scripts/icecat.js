import { ICECAT_PROXY_URL } from "./config.js";

export async function fetchIcecatProduct(icecatId) {
  const url = new URL(ICECAT_PROXY_URL, window.location.origin);
  url.searchParams.set("icecat_id", icecatId);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Icecat request failed (${response.status})`);
  }
  return response.json();
}
