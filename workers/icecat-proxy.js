const ICECAT_API_URL = "https://live.icecat.biz/api";
const ICECAT_FEATURE_POPULARITY_URL =
  "https://api.icecat.biz/feature-popularity/v1";
const USERS_DATABASE_API_URL =
  "https://users-logindb.aws-ap-northeast-1.turso.io/v2/pipeline";
const FEATURE_POPULARITY_SORT_FIELDS = new Set([
  "SORT_FIELD_SCORE",
  "SORT_FIELD_TWP",
  "SORT_FIELD_VELOCITY",
  "SORT_FIELD_PRODUCTS_WITH_FEATURE",
]);
const FEATURE_POPULARITY_LIFECYCLE_STATUSES = new Set([
  "LIFECYCLE_STATUS_DEPRECATED",
  "LIFECYCLE_STATUS_LEGACY",
  "LIFECYCLE_STATUS_EMERGING",
  "LIFECYCLE_STATUS_CORE",
  "LIFECYCLE_STATUS_STABLE",
]);

function isPositiveInteger(value) {
  return typeof value === "string" && /^[1-9]\d*$/.test(value);
}

function featurePopularityRequest(requestUrl) {
  const query = requestUrl.searchParams;
  const categoryId = query.get("categoryId");
  const brandId = query.get("brandId");
  const page = Number(query.get("page"));
  const perPage = Number(query.get("perPage"));
  const sortBy = query.get("sortBy");
  const sortOrder = query.get("sortOrder");
  const statuses = query.getAll("filter.lifecycleStatuses");
  const scoreMin = query.get("filter.score.min");
  const scoreMax = query.get("filter.score.max");

  if (!isPositiveInteger(categoryId)) {
    return { error: "A positive categoryId is required." };
  }
  if (brandId !== null && !isPositiveInteger(brandId)) {
    return { error: "brandId must be a positive integer." };
  }
  if (!Number.isSafeInteger(page) || page < 1) {
    return { error: "page must be a positive integer." };
  }
  if (!Number.isSafeInteger(perPage) || perPage < 1 || perPage > 1000) {
    return { error: "perPage must be between 1 and 1000." };
  }
  if (sortBy !== null && !FEATURE_POPULARITY_SORT_FIELDS.has(sortBy)) {
    return { error: "sortBy is not supported." };
  }
  if (
    sortOrder !== null &&
    sortOrder !== "SORT_ORDER_ASC" &&
    sortOrder !== "SORT_ORDER_DESC"
  ) {
    return { error: "sortOrder is not supported." };
  }
  if (
    statuses.length > 5 ||
    statuses.some((status) => !FEATURE_POPULARITY_LIFECYCLE_STATUSES.has(status)) ||
    new Set(statuses).size !== statuses.length
  ) {
    return { error: "Lifecycle statuses must be unique supported values." };
  }

  const parsedMin = scoreMin === null ? null : Number(scoreMin);
  const parsedMax = scoreMax === null ? null : Number(scoreMax);
  if (
    (scoreMin !== null &&
      (scoreMin.trim() === "" ||
        !Number.isFinite(parsedMin) ||
        parsedMin < 0 ||
        parsedMin > 1)) ||
    (scoreMax !== null &&
      (scoreMax.trim() === "" ||
        !Number.isFinite(parsedMax) ||
        parsedMax < 0 ||
        parsedMax > 1)) ||
    (parsedMin !== null && parsedMax !== null && parsedMin > parsedMax)
  ) {
    return { error: "Score bounds must be between 0 and 1, with min no greater than max." };
  }

  const upstreamUrl = new URL(ICECAT_FEATURE_POPULARITY_URL);
  upstreamUrl.searchParams.set("categoryId", categoryId);
  upstreamUrl.searchParams.set("page", String(page));
  upstreamUrl.searchParams.set("perPage", String(perPage));
  if (brandId !== null) upstreamUrl.searchParams.set("brandId", brandId);
  if (sortBy !== null) upstreamUrl.searchParams.set("sortBy", sortBy);
  if (sortOrder !== null) upstreamUrl.searchParams.set("sortOrder", sortOrder);
  for (const status of statuses) {
    upstreamUrl.searchParams.append("filter.lifecycleStatuses", status);
  }
  if (scoreMin !== null) upstreamUrl.searchParams.set("filter.score.min", scoreMin);
  if (scoreMax !== null) upstreamUrl.searchParams.set("filter.score.max", scoreMax);

  return { upstreamUrl };
}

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

async function loginRequest(request, env, origin) {
  if (!env.USERS_DATABASE_AUTH_TOKEN) {
    return jsonResponse({ error: "Login service is not configured." }, 500, origin);
  }

  const contentLength = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(contentLength) && contentLength > 4096) {
    return jsonResponse({ error: "Login request is too large." }, 413, origin);
  }

  let credentials;
  try {
    credentials = await request.json();
  } catch {
    return jsonResponse({ error: "A JSON login request is required." }, 400, origin);
  }

  if (
    !credentials ||
    typeof credentials !== "object" ||
    typeof credentials.username !== "string" ||
    typeof credentials.password !== "string" ||
    credentials.username.trim() === "" ||
    credentials.username.length > 256 ||
    credentials.password.length === 0 ||
    credentials.password.length > 1024
  ) {
    return jsonResponse({ error: "Username or password is invalid." }, 400, origin);
  }

  const username = credentials.username.trim();
  let upstream;
  try {
    upstream = await fetch(USERS_DATABASE_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.USERS_DATABASE_AUTH_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        requests: [
          {
            type: "execute",
            stmt: {
              sql: "SELECT id, username, password FROM users WHERE username = ? LIMIT 1",
              args: [{ type: "text", value: username }],
            },
          },
          { type: "close" },
        ],
      }),
    });
  } catch (error) {
    console.error("Login database request failed.", error);
    return jsonResponse({ error: "Login service could not be reached." }, 502, origin);
  }

  if (!upstream.ok) {
    console.error("Login database request failed with status.", upstream.status);
    return jsonResponse({ error: "Login service could not complete the request." }, 502, origin);
  }

  let payload;
  try {
    payload = await upstream.json();
  } catch {
    console.error("Login database returned invalid JSON.");
    return jsonResponse({ error: "Login service returned an invalid response." }, 502, origin);
  }

  const rows = payload?.results?.[0]?.response?.result?.rows;
  if (!Array.isArray(rows)) {
    console.error("Login database response did not contain query rows.");
    return jsonResponse({ error: "Login service returned an invalid response." }, 502, origin);
  }

  const row = rows[0];
  if (
    !row ||
    String(row[1]?.value ?? "") !== username ||
    String(row[2]?.value ?? "") !== credentials.password
  ) {
    return jsonResponse({ error: "Incorrect username or password." }, 401, origin);
  }

  return jsonResponse(
    {
      authenticated: true,
      user: {
        id: row[0]?.value ?? null,
        username: row[1].value,
      },
    },
    200,
    origin
  );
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
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin",
        },
      });
    }

    const requestUrl = new URL(request.url);
    if (
      requestUrl.pathname !== "/api/icecat" &&
      requestUrl.pathname !== "/live" &&
      requestUrl.pathname !== "/api/feature-popularity" &&
      requestUrl.pathname !== "/api/login"
    ) {
      return jsonResponse({ error: "Not found." }, 404, origin);
    }

    if (requestUrl.pathname === "/api/login") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed." }, 405, origin);
      }
      return loginRequest(request, env, origin);
    }

    if (request.method !== "GET") {
      return jsonResponse({ error: "Method not allowed." }, 405, origin);
    }

    if (requestUrl.pathname === "/api/feature-popularity") {
      if (!env.ICECAT_FEATURE_POPULARITY_ACCESS_KEY) {
        return jsonResponse(
          { error: "Feature popularity access key is not configured." },
          500,
          origin
        );
      }

      const { upstreamUrl, error } = featurePopularityRequest(requestUrl);
      if (error) return jsonResponse({ error }, 400, origin);

      let upstream;
      try {
        upstream = await fetch(upstreamUrl, {
          headers: {
            "Access-Key": env.ICECAT_FEATURE_POPULARITY_ACCESS_KEY,
            "Accept": "application/json",
          },
        });
      } catch (error) {
        console.error("Icecat feature popularity request failed.", error);
        return jsonResponse(
          { error: "Icecat feature popularity request failed." },
          502,
          origin
        );
      }

      const headers = new Headers({
        "Cache-Control": "private, max-age=300",
        "Content-Type": upstream.headers.get("Content-Type") || "application/json",
        "Access-Control-Allow-Origin": origin,
        "Vary": "Origin",
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers,
      });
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
