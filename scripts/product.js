import "./config.js";
import { getUserIdCookie } from "./auth.js";
import { fetchIcecatProduct } from "./icecat.js";

const params = new URLSearchParams(window.location.search);
const productId = params.get("product");

const accessActions = document.getElementById("product-access-actions");
const accessHint = document.getElementById("product-access-hint");
const productNameEl = document.getElementById("product-name");
const contentsEl = document.getElementById("contents");
const breadcrumbProductEl = document.getElementById("breadcrumb-product");
const breadcrumbIdEl = document.getElementById("breadcrumb-id");
const highlightsEl = document.getElementById("product-highlights");
const brandEl = document.getElementById("brand");

function renderAccessButton(icecatProductUrl) {
  accessActions.replaceChildren();
  const userId = getUserIdCookie();
  const button = document.createElement("button");
  button.type = "button";

  if (!userId) {
    button.textContent = "Log in to access";
    button.className = "product-access-btn is-guest";
    accessHint.textContent = "Sign in with your TechnoInfo account to open the external Icecat listing.";
    button.addEventListener("click", () => {
      const currentRelative = `product.html${window.location.search}`;
      window.location.assign(`login.html?redirect=${encodeURIComponent(currentRelative)}`);
    });
  } else {
    button.textContent = "Redirect to product page";
    button.className = "product-access-btn";
    accessHint.textContent = "You are signed in. Continue to the original Icecat product listing.";
    button.addEventListener("click", () => {
      window.location.assign(icecatProductUrl);
    });
  }

  accessActions.append(button);
}

function buildIcecatListingUrl(generalInfo, fallbackId) {
  if (generalInfo?.ProductUrl && /^https?:\/\//i.test(generalInfo.ProductUrl)) {
    return generalInfo.ProductUrl;
  }
  const brand = encodeURIComponent(generalInfo?.Brand || "brand");
  const partCode = encodeURIComponent(generalInfo?.BrandPartCode || fallbackId || "");
  const familyPart = generalInfo?.ProductFamily?.Value
    ? `${encodeURIComponent(generalInfo.ProductFamily.Value)}-`
    : "";
  const categoryName = generalInfo?.Category?.Name?.Value || "product";
  const gtin = Array.isArray(generalInfo?.GTIN)
    ? generalInfo.GTIN[0] || ""
    : generalInfo?.GTIN || "";
  const gtinPart = gtin ? `${gtin}-` : "";
  const title = generalInfo?.ProductName || generalInfo?.Title || "product";
  const id = generalInfo?.IcecatId ?? generalInfo?.IcecatID ?? fallbackId;

  return `https://icecat.biz/en/p/${brand}/${partCode}/${familyPart}${categoryName}-${gtinPart}${title}-${id}.html`
    .replaceAll(" ", "+")
    .toLowerCase();
}

function addHighlight(label, value) {
  if (!value) return;
  const box = document.createElement("div");
  box.className = "ti-highlight-box";
  const key = document.createElement("span");
  key.textContent = label;
  const val = document.createElement("strong");
  val.textContent = String(value);
  box.append(key, val);
  highlightsEl.append(box);
}

renderAccessButton(`https://icecat.biz/en/search?keyword=${encodeURIComponent(productId || "")}`);

if (!productId) {
  breadcrumbIdEl.textContent = "Missing ID";
  productNameEl.textContent = "No product selected";
  contentsEl.textContent = "Select a product from Popular Catalog or Product Search to view its full datasheet.";
} else {
  breadcrumbIdEl.textContent = `Icecat ID: ${productId}`;
  try {
    const data = await fetchIcecatProduct(productId);
    const productData = data.data || {};
    const generalInfo = productData.GeneralInfo || {};
    const productName = generalInfo.ProductName || generalInfo.Title || `Product ${productId}`;

    document.title = `${productName} — TechnoInfo`;
    breadcrumbProductEl.textContent = productName;
    breadcrumbIdEl.textContent = `Icecat ID: ${generalInfo.IcecatId ?? generalInfo.IcecatID ?? productId}`;
    productNameEl.textContent = productName;
    contentsEl.innerHTML =
      generalInfo.Description?.LongDesc ||
      generalInfo.Description?.MiddleDesc ||
      generalInfo.Description?.ShortDesc ||
      "No detailed product description available.";

    // Brand header
    brandEl.replaceChildren();
    if (generalInfo.BrandInfo?.BrandLogo) {
      const logo = document.createElement("img");
      logo.src = generalInfo.BrandInfo.BrandLogo;
      logo.alt = `${generalInfo.Brand || "Brand"} logo`;
      logo.className = "ti-brand-logo";
      brandEl.append(logo);
    }
    if (generalInfo.Brand) {
      const badge = document.createElement("span");
      badge.className = "ti-brand-badge";
      badge.textContent = generalInfo.Brand;
      brandEl.append(badge);
    }

    // Key identifiers
    highlightsEl.replaceChildren();
    addHighlight("Category", generalInfo.Category?.Name?.Value);
    addHighlight("Part Code (MPN)", generalInfo.BrandPartCode);
    const primaryGtin = Array.isArray(generalInfo.GTIN) ? generalInfo.GTIN[0] : generalInfo.GTIN;
    addHighlight("GTIN / EAN", primaryGtin);
    addHighlight("Release Date", generalInfo.ReleaseDate);

    // Update access button with exact product Icecat URL
    renderAccessButton(buildIcecatListingUrl(generalInfo, productId));

    // Gallery
    const gallery = Array.isArray(productData.Gallery) ? productData.Gallery : [];
    const mainImage = gallery[0]?.Pic || productData.Image?.HighPic || "";
    const carouselOne = document.getElementById("carousel-one");
    const carouselEl = document.getElementById("carousel");
    const indicatorEl = document.getElementById("product-indicator");

    if (mainImage) {
      carouselOne.src = mainImage;
      carouselOne.alt = productName;
    }
    for (let i = 1; i < gallery.length; i++) {
      const item = document.createElement("div");
      item.className = "carousel-item";
      const img = document.createElement("img");
      img.src = gallery[i].Pic;
      img.className = "d-block w-100 gallery";
      img.alt = `${productName} image ${i + 1}`;
      item.append(img);
      carouselEl.append(item);

      const dot = document.createElement("button");
      dot.type = "button";
      dot.dataset.bsTarget = "#carouselStacked";
      dot.dataset.bsSlideTo = String(i);
      dot.setAttribute("aria-label", `Slide ${i + 1}`);
      indicatorEl.append(dot);
    }

    // Feature badges
    const badgesEl = document.getElementById("badges");
    const featureLogos = Array.isArray(productData.FeatureLogos) ? productData.FeatureLogos : [];
    for (const logo of featureLogos) {
      const img = document.createElement("img");
      img.src = logo.LogoPic;
      img.alt = logo.Value || "Feature badge";
      img.title = logo.Value || "Feature badge";
      img.className = "badge-product";
      img.dataset.bsToggle = "dialog";
      img.dataset.bsTarget = "#exampleDialog";
      img.addEventListener("click", () => {
        document.getElementById("dialog-title").textContent = logo.Value || "Feature Badge";
        document.getElementById("dialog-badges").textContent =
          logo.Description?.Value || "No description provided.";
      });
      badgesEl.append(img);
    }

    // Specifications tabs
    const specTabs = document.getElementById("myTab");
    const specContent = document.getElementById("myTabContent");
    const featureGroups = Array.isArray(productData.FeaturesGroups) ? productData.FeaturesGroups : [];

    if (featureGroups.length === 0) {
      specContent.innerHTML = `<p class="text-muted mb-0">No detailed specification groups are available for this product.</p>`;
    } else {
      featureGroups.forEach((group, groupIndex) => {
        const tabId = `spec-tab-${groupIndex}`;
        const paneId = `spec-pane-${groupIndex}`;
        const isActive = groupIndex === 0;

        const li = document.createElement("li");
        li.className = "nav-item";
        li.role = "presentation";
        const btn = document.createElement("button");
        btn.className = `nav-link${isActive ? " active" : ""}`;
        btn.id = tabId;
        btn.dataset.bsToggle = "tab";
        btn.dataset.bsTarget = `#${paneId}`;
        btn.type = "button";
        btn.role = "tab";
        btn.setAttribute("aria-controls", paneId);
        btn.setAttribute("aria-selected", String(isActive));
        btn.textContent = group.FeatureGroup?.Name?.Value || `Group ${groupIndex + 1}`;
        li.append(btn);
        specTabs.append(li);

        const pane = document.createElement("div");
        pane.className = `tab-pane fade${isActive ? " show active" : ""}`;
        pane.id = paneId;
        pane.role = "tabpanel";
        pane.setAttribute("aria-labelledby", tabId);
        pane.tabIndex = 0;

        const grid = document.createElement("div");
        grid.className = "row row-cols-1 row-cols-sm-2 row-cols-xl-3 g-3";
        for (const feature of group.Features || []) {
          const col = document.createElement("div");
          col.className = "col";
          const card = document.createElement("div");
          card.className = "card h-100 spec-feature-card";
          const body = document.createElement("div");
          body.className = "card-body";

          const title = document.createElement("h4");
          title.className = "card-title";
          title.textContent = feature.Feature?.Name?.Value || "Specification";

          const desc = document.createElement("p");
          desc.className = "card-subtitle fg-3";
          desc.textContent = feature.Description || "";

          const val = document.createElement("p");
          val.className = "card-text";
          val.textContent = feature.PresentationValue || "—";

          body.append(title, desc, val);
          card.append(body);
          col.append(card);
          grid.append(col);
        }
        pane.append(grid);
        specContent.append(pane);
      });
    }

    // Spec tabs custom scrollbar
    const specTabsScrollbar = document.getElementById("specTabsScrollbar");
    const specTabsScrollbarThumb = document.getElementById("specTabsScrollbarThumb");
    let scrollbarDragStartX = 0;
    let scrollbarDragStartScroll = 0;
    let isDraggingScrollbar = false;

    function updateSpecTabsScrollbar() {
      const maxScroll = specTabs.scrollWidth - specTabs.clientWidth;
      specTabsScrollbar.hidden = maxScroll <= 0;
      if (specTabsScrollbar.hidden) return;

      const trackWidth = specTabsScrollbar.clientWidth;
      const thumbWidth = Math.min(
        trackWidth,
        Math.max(32, trackWidth * (specTabs.clientWidth / specTabs.scrollWidth))
      );
      const thumbTravel = trackWidth - thumbWidth;
      const scrollRatio = specTabs.scrollLeft / maxScroll;

      specTabsScrollbarThumb.style.width = `${thumbWidth}px`;
      specTabsScrollbarThumb.style.transform = `translateX(${scrollRatio * thumbTravel}px)`;
      specTabsScrollbar.setAttribute("aria-valuenow", String(Math.round(scrollRatio * 100)));
    }

    specTabs.addEventListener("scroll", updateSpecTabsScrollbar);
    window.addEventListener("resize", updateSpecTabsScrollbar);
    specTabsScrollbar.addEventListener("pointerdown", (event) => {
      const maxScroll = specTabs.scrollWidth - specTabs.clientWidth;
      if (maxScroll <= 0) return;
      if (event.target === specTabsScrollbarThumb) {
        isDraggingScrollbar = true;
        scrollbarDragStartX = event.clientX;
        scrollbarDragStartScroll = specTabs.scrollLeft;
        specTabsScrollbar.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }
      const track = specTabsScrollbar.getBoundingClientRect();
      const thumb = specTabsScrollbarThumb.getBoundingClientRect();
      const thumbTravel = specTabsScrollbar.clientWidth - thumb.width;
      if (thumbTravel <= 0) return;
      const thumbOffset = Math.max(
        0,
        Math.min(thumbTravel, event.clientX - track.left - thumb.width / 2)
      );
      specTabs.scrollLeft = (thumbOffset / thumbTravel) * maxScroll;
    });
    specTabsScrollbar.addEventListener("pointermove", (event) => {
      if (!isDraggingScrollbar) return;
      const maxScroll = specTabs.scrollWidth - specTabs.clientWidth;
      const thumbTravel = specTabsScrollbar.clientWidth - specTabsScrollbarThumb.offsetWidth;
      if (thumbTravel > 0) {
        specTabs.scrollLeft =
          scrollbarDragStartScroll + ((event.clientX - scrollbarDragStartX) / thumbTravel) * maxScroll;
      }
    });
    specTabsScrollbar.addEventListener("pointerup", () => {
      isDraggingScrollbar = false;
    });
    specTabsScrollbar.addEventListener("pointercancel", () => {
      isDraggingScrollbar = false;
    });
    specTabsScrollbar.addEventListener("keydown", (event) => {
      const pageSize = specTabs.clientWidth;
      switch (event.key) {
        case "ArrowLeft":
          specTabs.scrollLeft -= 40;
          break;
        case "ArrowRight":
          specTabs.scrollLeft += 40;
          break;
        case "PageUp":
          specTabs.scrollLeft -= pageSize;
          break;
        case "PageDown":
          specTabs.scrollLeft += pageSize;
          break;
        case "Home":
          specTabs.scrollLeft = 0;
          break;
        case "End":
          specTabs.scrollLeft = specTabs.scrollWidth;
          break;
        default:
          return;
      }
      event.preventDefault();
    });
    requestAnimationFrame(updateSpecTabsScrollbar);

    // Multimedia
    const multimediaList = Array.isArray(productData.Multimedia) ? productData.Multimedia : [];
    const mediaTabs = document.getElementById("myTabM");
    const mediaContentEl = document.getElementById("myTabContentM");

    if (multimediaList.length === 0) {
      mediaContentEl.innerHTML = `<p class="text-muted mb-0">No multimedia assets or downloadable datasheets are attached to this product.</p>`;
    } else {
      multimediaList.forEach((media, mediaIndex) => {
        const tabId = `media-tab-${mediaIndex}`;
        const paneId = `media-pane-${mediaIndex}`;
        const isActive = mediaIndex === 0;

        const li = document.createElement("li");
        li.className = "nav-item";
        li.role = "presentation";
        const btn = document.createElement("button");
        btn.className = `nav-link${isActive ? " active" : ""}`;
        btn.id = tabId;
        btn.dataset.bsToggle = "tab";
        btn.dataset.bsTarget = `#${paneId}`;
        btn.type = "button";
        btn.role = "tab";
        btn.setAttribute("aria-controls", paneId);
        btn.setAttribute("aria-selected", String(isActive));
        btn.textContent = media.Description || `Media ${mediaIndex + 1}`;
        li.append(btn);
        mediaTabs.append(li);

        const pane = document.createElement("div");
        pane.className = `tab-pane fade${isActive ? " show active" : ""}`;
        pane.id = paneId;
        pane.role = "tabpanel";
        pane.setAttribute("aria-labelledby", tabId);
        pane.tabIndex = 0;

        if (media.ContentType === "video/mp4") {
          pane.innerHTML = `<video class="product-video" controls playsinline preload="metadata" poster="${media.PreviewUrl || ""}">
            <source src="${media.URL}" type="${media.ContentType}">
            Your browser does not support embedded video. <a href="${media.URL}">Open the video</a>.
          </video>`;
        } else if (media.ContentType === "application/pdf") {
          pane.innerHTML = `<object data="${media.URL}" type="application/pdf" width="100%" height="600px">
            <p>Your browser cannot display this PDF. <a href="${media.URL}">Download it here</a>.</p>
          </object>`;
        } else {
          const p = document.createElement("p");
          p.textContent = `External resource (${media.ContentType || "file"}): `;
          const a = document.createElement("a");
          a.href = media.URL;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = media.URL;
          p.append(a);
          pane.append(p);
        }

        mediaContentEl.append(pane);
      });
    }

    // Related products
    const relatedList = Array.isArray(productData.ProductRelated) ? productData.ProductRelated : [];
    const similarEl = document.getElementById("similar");
    if (relatedList.length === 0) {
      similarEl.innerHTML = `<div class="col-12"><p class="text-muted mb-0">No related products listed.</p></div>`;
    } else {
      const relatedResults = await Promise.allSettled(
        relatedList.slice(0, 6).map((related) => fetchIcecatProduct(related.IcecatID))
      );
      let renderedCount = 0;
      for (const result of relatedResults) {
        if (result.status !== "fulfilled") continue;
        const relatedData = result.value?.data;
        const info = relatedData?.GeneralInfo;
        if (!info) continue;
        const relId = info.IcecatId ?? info.IcecatID;

        const col = document.createElement("div");
        col.className = "col";
        const card = document.createElement("section");
        card.className = "card h-100 product-card";

        const imgUrl = relatedData.Gallery?.[0]?.Pic || relatedData.Image?.HighPic || "";
        if (imgUrl) {
          const img = document.createElement("img");
          img.src = imgUrl;
          img.className = "card-img-top";
          img.alt = info.ProductName || "Related product";
          img.loading = "lazy";
          card.append(img);
        } else {
          const ph = document.createElement("div");
          ph.className = "product-card-image-placeholder";
          ph.textContent = "No image available";
          card.append(ph);
        }

        const body = document.createElement("div");
        body.className = "card-body d-flex flex-column";
        const title = document.createElement("h3");
        title.className = "card-title";
        title.textContent = info.ProductName || `Product ${relId}`;
        const desc = document.createElement("p");
        desc.className = "card-text";
        desc.textContent = info.Description?.MiddleDesc || "";
        const link = document.createElement("a");
        link.href = `product.html?product=${encodeURIComponent(relId)}`;
        link.className = "btn-solid theme-primary mt-auto";
        link.textContent = "View datasheet";
        body.append(title, desc, link);
        card.append(body);
        col.append(card);
        similarEl.append(col);
        renderedCount += 1;
      }
      if (renderedCount === 0) {
        similarEl.innerHTML = `<div class="col-12"><p class="text-muted mb-0">No publicly accessible related products available.</p></div>`;
      }
    }
  } catch (error) {
    console.error(error);
    productNameEl.textContent = "Product datasheet unavailable";
    contentsEl.textContent =
      error instanceof Error
        ? error.message
        : "This product could not be loaded from Open Icecat.";
  }
}
