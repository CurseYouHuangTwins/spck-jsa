const USERS_DATABASE_API_URL =
  "https://users-logindb.aws-ap-northeast-1.turso.io/v2/pipeline";
const ICECAT_CATALOG_URL =
  "https://icecat.biz/en/search/computers-peripherals";
const ICECAT_CATALOG_PRODUCTS_URL =
  "https://icecat.biz/search/rest/get-products-list";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Api-Token, MCP-Protocol-Version, Mcp-Session-Id, Last-Event-ID, Mcp-Method, Mcp-Name",
  "Access-Control-Expose-Headers":
    "Mcp-Session-Id, MCP-Protocol-Version, Content-Type",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
};

function cleanSecret(value) {
  return (value ?? "").replace(/[^\x21-\x7E]/g, "");
}

function jsonResponse(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function parseAuthBody(request, actionLabel) {
  let rawBody;
  try {
    rawBody = await request.text();
  } catch {
    return { error: `A JSON ${actionLabel} request is required.`, status: 400 };
  }

  if (new TextEncoder().encode(rawBody).length > 4096) {
    return { error: `${actionLabel} request is too large.`, status: 413 };
  }

  let credentials;
  try {
    credentials = JSON.parse(rawBody);
  } catch {
    return { error: `A JSON ${actionLabel} request is required.`, status: 400 };
  }

  if (
    !credentials ||
    typeof credentials !== "object" ||
    typeof credentials.username !== "string" ||
    typeof credentials.password !== "string"
  ) {
    return { error: "Username or password is invalid.", status: 400 };
  }

  return {
    username: credentials.username.trim(),
    password: credentials.password,
  };
}

async function queryTurso(token, requests) {
  const upstream = await fetch(USERS_DATABASE_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ requests: [...requests, { type: "close" }] }),
  });

  if (!upstream.ok) {
    console.error("Turso database request failed with status", upstream.status);
    return { error: "Database service could not complete the request.", status: 502 };
  }

  let payload;
  try {
    payload = await upstream.json();
  } catch {
    console.error("Turso database returned invalid JSON");
    return { error: "Database service returned an invalid response.", status: 502 };
  }

  const results = payload?.results;
  if (!Array.isArray(results)) {
    return { error: "Database service returned an invalid response.", status: 502 };
  }

  for (const result of results) {
    if (result?.type === "error") {
      console.error("Turso database query failed", {
        code: result.error?.code,
        message: result.error?.message,
      });
      return {
        error: "Database query failed. Check the Worker logs.",
        status: 502,
      };
    }
  }

  return { results };
}

async function handleLogin(request, env) {
  const token = cleanSecret(env.USERS_DATABASE_AUTH_TOKEN);
  if (!token) {
    return jsonResponse({ error: "Login service is not configured." }, 500);
  }

  const parsed = await parseAuthBody(request, "Login");
  if (parsed.error) return jsonResponse({ error: parsed.error }, parsed.status);

  const { username, password } = parsed;
  if (
    username === "" ||
    username.length > 256 ||
    password.length === 0 ||
    password.length > 1024
  ) {
    return jsonResponse({ error: "Username or password is invalid." }, 400);
  }

  let db;
  try {
    db = await queryTurso(token, [
      {
        type: "execute",
        stmt: {
          sql: "SELECT id, username, password FROM users WHERE username = ? LIMIT 1",
          args: [{ type: "text", value: username }],
        },
      },
    ]);
  } catch (error) {
    console.error("Login database request failed", error);
    return jsonResponse({ error: "Login service could not be reached." }, 502);
  }

  if (db.error) return jsonResponse({ error: db.error }, db.status);

  const rows = db.results[0]?.response?.result?.rows;
  if (!Array.isArray(rows)) {
    return jsonResponse({ error: "Login service returned an invalid response." }, 502);
  }

  const row = rows[0];
  if (
    !row ||
    String(row[1]?.value ?? "") !== username ||
    String(row[2]?.value ?? "") !== password
  ) {
    return jsonResponse({ error: "Incorrect username or password." }, 401);
  }

  return jsonResponse(
    {
      authenticated: true,
      user: {
        id: row[0]?.value ?? null,
        username: row[1].value,
      },
    },
    200
  );
}

async function handleRegister(request, env) {
  const token = cleanSecret(env.USERS_DATABASE_AUTH_TOKEN);
  if (!token) {
    return jsonResponse({ error: "Registration service is not configured." }, 500);
  }

  const parsed = await parseAuthBody(request, "Registration");
  if (parsed.error) return jsonResponse({ error: parsed.error }, parsed.status);

  const { username, password } = parsed;
  if (
    username.length < 3 ||
    username.length > 256 ||
    password.length < 4 ||
    password.length > 1024
  ) {
    return jsonResponse(
      { error: "Username must be 3-256 characters and password at least 4 characters." },
      400
    );
  }

  let existingDb;
  try {
    existingDb = await queryTurso(token, [
      {
        type: "execute",
        stmt: {
          sql: "SELECT id FROM users WHERE username = ? LIMIT 1",
          args: [{ type: "text", value: username }],
        },
      },
    ]);
  } catch (error) {
    console.error("Registration lookup failed", error);
    return jsonResponse({ error: "Registration service could not be reached." }, 502);
  }

  if (existingDb.error) {
    return jsonResponse({ error: existingDb.error }, existingDb.status);
  }

  const existingRows = existingDb.results[0]?.response?.result?.rows;
  if (!Array.isArray(existingRows)) {
    return jsonResponse({ error: "Registration service returned an invalid response." }, 502);
  }
  if (existingRows.length > 0) {
    return jsonResponse({ error: "That username is already registered." }, 409);
  }

  let insertDb;
  try {
    insertDb = await queryTurso(token, [
      {
        type: "execute",
        stmt: {
          sql: "INSERT INTO users (username, password) VALUES (?, ?)",
          args: [
            { type: "text", value: username },
            { type: "text", value: password },
          ],
        },
      },
      {
        type: "execute",
        stmt: {
          sql: "SELECT id, username FROM users WHERE username = ? LIMIT 1",
          args: [{ type: "text", value: username }],
        },
      },
    ]);
  } catch (error) {
    console.error("Registration insert failed", error);
    return jsonResponse({ error: "Registration service could not be reached." }, 502);
  }

  if (insertDb.error) {
    return jsonResponse({ error: insertDb.error }, insertDb.status);
  }

  const createdRow = insertDb.results[1]?.response?.result?.rows?.[0];
  if (!createdRow) {
    return jsonResponse(
      { error: "Registration completed but user record could not be loaded." },
      502
    );
  }

  return jsonResponse(
    {
      authenticated: true,
      user: {
        id: createdRow[0]?.value ?? null,
        username: String(createdRow[1]?.value ?? username),
      },
    },
    201
  );
}

function renderCatalogCardsHtml(productsPayload) {
  const items = Array.isArray(productsPayload?.products) ? productsPayload.products : [];
  const cardsHtml = items
    .map((item) => {
      const id = String(item.product_id ?? "").trim();
      const title = escapeHtml(item.title || item.name || `Product ${id}`);
      const brand = escapeHtml(item.manufacturer_name || "");
      const code = escapeHtml(item.mpn || id);
      const category = escapeHtml(item.category_name || "");
      const categoryId = escapeHtml(item.category_id || "");
      const rawDesc = String(item.short_summary_description || item.long_summary_description || "");
      const safeDesc = escapeHtml(rawDesc).replace(/&lt;br\s*\/?&gt;/gi, "<br>");
      const href = escapeHtml(
        item.productUrl || item.url || `/en/p/product/mpn/cat-${id}.html`
      );
      const isRestricted = Number(item.is_sponsor) === 0;
      const imageSrc = isRestricted
        ? "/dist/bf5b29be20491922b906.jpg"
        : item.main_picture_id
          ? `https://images.icecat.biz/img/norm/medium/${encodeURIComponent(id)}.jpg`
          : "/dist/bf5b29be20491922b906.jpg";

      return `<div class="src-routes-search-product-item-raw-style__mainPart--3CHo0" data-icecat-id="${escapeHtml(id)}" data-category="${category}" data-category-id="${categoryId}">
  <div class="src-routes-search-product-item-raw-style__containerImages--dNYGr">
    <div class="src-routes-search-product-item-raw-style__sponsor--WuCZa">${brand}</div>
    <a href="${href}" class="src-routes-search-components-product-image-style__productImage--LIOft"><img width="62" height="62" title="${title}" src="${escapeHtml(imageSrc)}" alt="product image"></a>
  </div>
  <div class="src-routes-search-product-item-raw-style__containerText--ldELF">
    <div class="src-routes-search-product-item-raw-style__description--XG6Pc">
      <div class="src-routes-search-product-item-raw-style__titleContainer--F3LKg">
        <a class="src-routes-search-product-item-raw-style__descriptionTitle--a0Zsv" href="${href}">${title}</a>
        <div class="src-routes-search-product-item-raw-style__codes--wqoHm"><span class="src-routes-search-product-item-raw-style__code--oMiv2">${code}</span></div>
      </div>
      <p class="src-routes-search-product-item-raw-style__descriptionText--wkkse">${safeDesc}<a href="${href}" data-analytics-id="search.product.more">More</a></p>
    </div>
  </div>
</div>`;
    })
    .join("\n");

  const count = Number(productsPayload?.info?.count ?? items.length) || 0;
  const nextPage = productsPayload?.nextPage ?? "";
  return `<div data-catalog-total="${escapeHtml(count)}" data-next-page="${escapeHtml(nextPage)}">\n${cardsHtml}\n</div>`;
}

async function handleCatalogSearch(requestUrl) {
  const pageValue = requestUrl.searchParams.get("page") || "0";
  const page = Number(pageValue);
  const searchString = (requestUrl.searchParams.get("q") || "").trim();
  const brand = (requestUrl.searchParams.get("brand") || "").trim();
  const category = (requestUrl.searchParams.get("category") || "").trim();
  const format = (requestUrl.searchParams.get("format") || "json").toLowerCase();

  if (!/^(0|[1-9]\d*)$/.test(pageValue) || !Number.isSafeInteger(page) || page > 10000) {
    return jsonResponse({ error: "page must be an integer between 0 and 10000." }, 400);
  }
  if (searchString.length > 200 || brand.length > 120 || category.length > 120) {
    return jsonResponse({ error: "Search filter values are too long." }, 400);
  }

  const catalogPageUrl = new URL(ICECAT_CATALOG_URL);
  catalogPageUrl.searchParams.set("sort", "feedback-");

  const searchParams = {};
  if (searchString) searchParams.keyword = searchString;
  if (brand) searchParams.supplierLocalName = brand;
  if (/^[1-9]\d*$/.test(category)) searchParams.categoryId = category;

  let productsResponse;
  try {
    productsResponse = await fetch(ICECAT_CATALOG_PRODUCTS_URL, {
      method: "POST",
      headers: {
        Accept: "application/json, text/plain, */*",
        "Content-Type": "application/json",
        Origin: "https://icecat.biz",
        Referer: catalogPageUrl.href,
      },
      body: JSON.stringify({
        searchString,
        sort: ["feedback", ""],
        tmp: null,
        params: searchParams,
        codes: { ean: [], mpn: [] },
        facetParams: [],
        p: page,
      }),
    });
  } catch (error) {
    console.error("Icecat catalog product request failed", error);
    return jsonResponse({ error: "Icecat product search could not be reached." }, 502);
  }

  let products;
  try {
    products = await productsResponse.json();
  } catch {
    return jsonResponse({ error: "Icecat product search returned invalid JSON." }, 502);
  }

  if (!productsResponse.ok || !Array.isArray(products?.products)) {
    return jsonResponse(
      { error: products?.message || "Icecat product search failed." },
      productsResponse.ok ? 502 : productsResponse.status
    );
  }

  if (format === "html") {
    return new Response(renderCatalogCardsHtml(products), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "Cache-Control": "no-store",
        "Content-Type": "text/html; charset=utf-8",
      },
    });
  }

  return jsonResponse(products, 200);
}

export default {
  async fetch(request, env) {
    try {
      const apiKey = cleanSecret(env.ICECAT_API_KEY);
      const requestUrl = new URL(request.url);

      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const isMCP = requestUrl.pathname === "/mcp";
      const isLogin = requestUrl.pathname === "/api/login";
      const isRegister = requestUrl.pathname === "/api/register";
      const isCatalogSearch = requestUrl.pathname === "/api/catalog-search";

      if (isMCP && request.method === "GET") {
        console.log("GET /mcp -> 405", request.headers.get("Accept"));
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: null,
            error: { code: -32000, message: "Method not allowed: no GET stream" },
          }),
          {
            status: 405,
            headers: {
              ...CORS_HEADERS,
              Allow: "POST, DELETE, OPTIONS",
              "Content-Type": "application/json",
            },
          }
        );
      }

      if (
        request.method !== "GET" &&
        !(isMCP && ["POST", "DELETE"].includes(request.method)) &&
        !(isLogin && request.method === "POST") &&
        !(isRegister && request.method === "POST")
      ) {
        return new Response("Method not allowed", {
          status: 405,
          headers: CORS_HEADERS,
        });
      }

      if (isLogin) {
        return handleLogin(request, env);
      }

      if (isRegister) {
        return handleRegister(request, env);
      }

      if (isCatalogSearch) {
        return handleCatalogSearch(requestUrl);
      }

      if (!apiKey) {
        return new Response("Worker secret ICECAT_API_KEY is not configured", {
          status: 500,
          headers: CORS_HEADERS,
        });
      }

      let upstreamUrl;
      const upstreamHeaders = new Headers();
      let fetchOptions = {};

      if (requestUrl.pathname === "/live") {
        const icecatId = requestUrl.searchParams.get("icecat_id");
        if (!icecatId || !/^\d+$/.test(icecatId)) {
          return new Response("A numeric icecat_id is required", {
            status: 400,
            headers: CORS_HEADERS,
          });
        }
        const username = cleanSecret(env.ICECAT_USERNAME);
        if (!username) {
          return new Response("Worker variable ICECAT_USERNAME is not configured", {
            status: 500,
            headers: CORS_HEADERS,
          });
        }
        const bearer = cleanSecret(env.ICECAT_BEARER);
        if (!bearer) {
          return new Response("Worker secret ICECAT_BEARER is not configured", {
            status: 500,
            headers: CORS_HEADERS,
          });
        }
        const url = new URL("https://live.icecat.biz/api");
        url.searchParams.set("lang", "EN");
        url.searchParams.set("icecat_id", icecatId);
        url.searchParams.set("UserName", username);
        upstreamUrl = url.toString();
        upstreamHeaders.set("Authorization", `Bearer ${bearer}`);
      } else if (requestUrl.pathname === "/daily-index.xml.gz") {
        upstreamUrl = "https://data.icecat.biz/export/freexml/EN/daily.index.xml.gz";
        upstreamHeaders.set("api-token", apiKey);
      } else if (requestUrl.pathname === "/suppliers.xml.gz") {
        upstreamUrl = "https://data.icecat.biz/export/freexml/refs/SuppliersList.xml.gz";
        upstreamHeaders.set("api-token", apiKey);
      } else if (isMCP) {
        upstreamUrl = "https://mcp.icecat.biz";
        upstreamHeaders.set("Api-Token", apiKey);
        upstreamHeaders.set("Accept", "application/json, text/event-stream");
        const forwardHeaders = [
          "Content-Type",
          "MCP-Protocol-Version",
          "Mcp-Session-Id",
          "Last-Event-ID",
          "Mcp-Method",
          "Mcp-Name",
        ];
        for (const name of forwardHeaders) {
          const value = request.headers.get(name);
          if (value) {
            upstreamHeaders.set(name, value);
          }
        }
        fetchOptions = {
          method: request.method,
          headers: upstreamHeaders,
        };
        if (request.method === "POST") {
          fetchOptions.body = await request.text();
        }
      } else {
        return new Response("Not found", {
          status: 404,
          headers: CORS_HEADERS,
        });
      }

      let upstreamResponse;
      try {
        upstreamResponse = isMCP
          ? await fetch(upstreamUrl, fetchOptions)
          : await fetch(upstreamUrl, { headers: upstreamHeaders });
      } catch (error) {
        console.error("Icecat upstream request failed", error);
        return new Response("Icecat upstream request failed", {
          status: 502,
          headers: CORS_HEADERS,
        });
      }

      const responseHeaders = new Headers(upstreamResponse.headers);
      for (const [name, value] of Object.entries(CORS_HEADERS)) {
        responseHeaders.set(name, value);
      }
      return new Response(upstreamResponse.body, {
        status: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders,
      });
    } catch (error) {
      console.error("UNCAUGHT WORKER ERROR:", error);
      console.error("STACK:", error?.stack);
      return new Response(
        `Worker exception: ${error?.message || String(error)}`,
        {
          status: 500,
          headers: {
            "Content-Type": "text/plain",
            "Access-Control-Allow-Origin": "*",
          },
        }
      );
    }
  },
};
