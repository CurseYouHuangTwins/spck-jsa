import { clearAuthSession, getCurrentUser, getUserIdCookie } from "./auth.js";

function ensureStylesheet(href, integrity) {
  const existing = [...document.head.querySelectorAll('link[rel="stylesheet"]')].some(
    (link) => link.getAttribute("href") === href
  );
  if (existing) return;

  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  if (integrity) {
    link.integrity = integrity;
    link.crossOrigin = "anonymous";
  }
  document.head.appendChild(link);
}

ensureStylesheet(
  "https://cdn.jsdelivr.net/npm/bootstrap@6.0.0-alpha.1/dist/css/bootstrap.min.css",
  "https://cdn.jsdelivr.net/npm/bootstrap@6.0.0-alpha.1/dist/css/bootstrap.min.css"
    ? "sha384-B/GM4XqrwHnWXNOWMbloTmrYXZg10cakYGmpfsR/bbzQ6JAJI4ihuyADKLnBgrCe"
    : undefined
);
ensureStylesheet("css/style.css");

if (!document.head.querySelector('link[rel="icon"]')) {
  const icon = document.createElement("link");
  icon.rel = "icon";
  icon.type = "image/x-icon";
  icon.href = "favicon.ico";
  document.head.appendChild(icon);
}

function escapeAttr(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function currentSearchValue() {
  const params = new URLSearchParams(window.location.search);
  return params.get("q") || params.get("search") || "";
}

function activeRoute() {
  const path = window.location.pathname.toLowerCase();
  if (path.endsWith("search.html")) return "search";
  if (path.endsWith("product.html")) return "product";
  if (path.endsWith("login.html")) return "login";
  if (path.endsWith("register.html")) return "register";
  return "home";
}

function renderAuthNavMarkup() {
  const userId = getUserIdCookie();
  if (userId) {
    const user = getCurrentUser();
    const label = user?.username ? escapeAttr(user.username) : `ID ${escapeAttr(userId)}`;
    return `<div class="ti-nav-auth">
      <span class="ti-user-pill" title="Signed in for 2 days">
        <span class="ti-user-dot" aria-hidden="true"></span>
        <span>${label}</span>
      </span>
      <button type="button" class="btn-outline theme-secondary ti-nav-btn" id="ti-logout-btn">Log out</button>
    </div>`;
  }
  const currentTarget = encodeURIComponent(
    `${window.location.pathname.split("/").pop() || "index.html"}${window.location.search}`
  );
  return `<div class="ti-nav-auth">
    <a class="ti-nav-link-btn" href="login.html?redirect=${currentTarget}">Log in</a>
    <a class="btn-solid theme-primary ti-nav-btn" href="register.html?redirect=${currentTarget}">Register</a>
  </div>`;
}

if (!document.getElementById("ti-navbar")) {
  const route = activeRoute();
  const searchVal = escapeAttr(currentSearchValue());
  const navbarHtml = `<header class="ti-site-header" id="ti-navbar">
  <nav class="navbar md:navbar-expand ti-navbar">
    <div class="container-fluid ti-nav-inner">
      <a class="navbar-brand ti-brand" href="index.html">
        <span class="ti-brand-mark" aria-hidden="true">TI</span>
        <span class="ti-brand-text">
          <strong>TechnoInfo</strong>
          <small>Product Specifications &amp; Datasheets</small>
        </span>
      </a>
      <button class="btn-icon navbar-toggler" type="button" data-bs-toggle="drawer" data-bs-target="#navbarDrawer" aria-controls="navbarDrawer" aria-expanded="false" aria-label="Toggle navigation">
        <span class="navbar-toggler-icon" aria-hidden="true"></span>
      </button>
      <dialog class="drawer drawer-end" tabindex="-1" id="navbarDrawer" aria-labelledby="navbarDrawerLabel">
        <div class="drawer-header">
          <h5 class="drawer-title" id="navbarDrawerLabel">TechnoInfo Menu</h5>
          <button type="button" class="btn-close" data-bs-dismiss="drawer" aria-label="Close"></button>
        </div>
        <div class="drawer-body mb-2 md:mb-0 ti-drawer-body">
          <ul class="nav navbar-nav me-auto ti-nav-links">
            <li class="nav-item">
              <a class="nav-link${route === "home" ? " active" : ""}" href="index.html">Popular Catalog</a>
            </li>
            <li class="nav-item">
              <a class="nav-link${route === "search" ? " active" : ""}" href="search.html">Product Search</a>
            </li>
          </ul>
          <form class="hstack gap-2 ti-nav-search" role="search" action="search.html" method="get">
            <input class="form-control" name="q" type="search" value="${searchVal}" placeholder="Search products, MPN, brand..." aria-label="Search products">
            <button class="btn-outline theme-primary" type="submit">Search</button>
          </form>
          ${renderAuthNavMarkup()}
        </div>
      </dialog>
    </div>
  </nav>
</header>`;

  document.body.insertAdjacentHTML("afterbegin", navbarHtml);

  const logoutBtn = document.getElementById("ti-logout-btn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", () => {
      clearAuthSession();
      window.location.reload();
    });
  }
}

if (!document.getElementById("ti-footer")) {
  const footerHtml = `<footer class="ti-site-footer" id="ti-footer">
  <div class="ti-footer-inner">
    <div class="ti-footer-brand">
      <strong>TechnoInfo</strong>
      <span>Structured hardware datasheets, specifications, and media powered by Icecat.</span>
    </div>
    <ul class="nav ti-footer-links">
      <li class="nav-item"><a href="index.html" class="nav-link">Popular Products</a></li>
      <li class="nav-item"><a href="search.html" class="nav-link">Catalog Search</a></li>
      <li class="nav-item"><a href="login.html" class="nav-link">Sign In</a></li>
      <li class="nav-item"><a href="register.html" class="nav-link">Register</a></li>
    </ul>
    <p class="ti-footer-credit">Product information &amp; specifications provided by Icecat Open Catalog.</p>
  </div>
</footer>`;

  document.body.insertAdjacentHTML("beforeend", footerHtml);
}

if (!document.querySelector('script[data-ti-bootstrap="true"]')) {
  const bootstrapScript = document.createElement("script");
  bootstrapScript.type = "module";
  bootstrapScript.src =
    "https://cdn.jsdelivr.net/npm/bootstrap@6.0.0-alpha.1/dist/js/bootstrap.bundle.min.js";
  bootstrapScript.crossOrigin = "anonymous";
  bootstrapScript.dataset.tiBootstrap = "true";
  document.body.appendChild(bootstrapScript);
}

export const ICECAT_PROXY_URL = "https://snowy-pine-57a7.hung027558.workers.dev/live";
export const WORKER_ORIGIN = "https://snowy-pine-57a7.hung027558.workers.dev";
