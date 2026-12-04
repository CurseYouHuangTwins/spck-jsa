const ICECAT_API_URL = "https://live.icecat.biz/api";

function jsonResponse(body, status, origin) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (!env.ALLOWED_ORIGIN) {
      return jsonResponse({ error: "Icecat proxy is not configured." }, 500, origin);
    }
    if (origin && origin !== env.ALLOWED_ORIGIN) {
      return jsonResponse({ error: "Origin is not allowed." }, 403);
    }

    if (request.method === "OPTIONS") {
      if (!origin) {
        return jsonResponse({ error: "Origin is not allowed." }, 403);
      }
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin",
        },
      });
    }

    if (request.method !== "GET") {
      return jsonResponse({ error: "Method not allowed." }, 405, origin);
    }

    const requestUrl = new URL(request.url);
    if (requestUrl.pathname !== "/api/icecat") {
      return jsonResponse({ error: "Not found." }, 404, origin);
    }

    const icecatId = requestUrl.searchParams.get("icecat_id");
    if (!icecatId || !/^\d+$/.test(icecatId)) {
      return jsonResponse({ error: "A numeric icecat_id is required." }, 400, origin);
    }

    if (!env.ICECAT_API_TOKEN || !env.ICECAT_CONTENT_TOKEN || !env.ICECAT_USERNAME) {
      return jsonResponse({ error: "Icecat proxy is not configured." }, 500, origin);
    }

    const upstreamUrl = new URL(ICECAT_API_URL);
    upstreamUrl.searchParams.set("lang", "EN");
    upstreamUrl.searchParams.set("icecat_id", icecatId);
    upstreamUrl.searchParams.set("UserName", env.ICECAT_USERNAME);

    let upstream;
    try {
      upstream = await fetch(upstreamUrl, {
        headers: {
          "api-token": env.ICECAT_API_TOKEN,
          "content-token": env.ICECAT_CONTENT_TOKEN,
        },
      });
    } catch (error) {
      console.error("Icecat upstream request failed.", error);
      return jsonResponse({ error: "Icecat upstream request failed." }, 502, origin);
    }

    const headers = new Headers({
      "Cache-Control": "no-store",
      "Content-Type": upstream.headers.get("Content-Type") || "application/json",
      "Access-Control-Allow-Origin": origin,
      "Vary": "Origin",
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers,
    });
  },
};
