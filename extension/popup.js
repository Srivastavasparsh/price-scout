const API_BASE = "http://127.0.0.1:8000";

const SHOPPING_DOMAINS = [
  "amazon.in",
  "flipkart.com",
  "myntra.com",
  "ajio.com",
  "croma.com",
  "reliancedigital.in",
  "tatacliq.com",
  "jiomart.com",
  "nykaa.com",
  "vijaysales.com",
];

const DOMAIN_STORE_LABELS = {
  "amazon.in": "Amazon.in",
  "flipkart.com": "Flipkart",
  "myntra.com": "Myntra",
  "ajio.com": "AJIO",
  "croma.com": "Croma",
  "reliancedigital.in": "Reliance Digital",
  "tatacliq.com": "Tata CLiQ",
  "jiomart.com": "JioMart",
  "nykaa.com": "Nykaa",
  "vijaysales.com": "Vijay Sales",
};

const queryInput = document.getElementById("queryInput");
const searchForm = document.getElementById("searchForm");
const searchBtn = document.getElementById("searchBtn");
const siteBadge = document.getElementById("siteBadge");
const errorBox = document.getElementById("errorBox");
const controlsBar = document.getElementById("controlsBar");
const trustedToggle = document.getElementById("trustedToggle");
const refreshBtn = document.getElementById("refreshBtn");
const cacheTag = document.getElementById("cacheTag");
const verdictBox = document.getElementById("verdictBox");
const verdictTitle = document.getElementById("verdictTitle");
const verdictSub = document.getElementById("verdictSub");
const summaryBox = document.getElementById("summaryBox");
const bestPriceEl = document.getElementById("bestPrice");
const savingsTextEl = document.getElementById("savingsText");
const summaryMetaEl = document.getElementById("summaryMeta");
const statusBox = document.getElementById("statusBox");
const offersList = document.getElementById("offersList");

let latestData = null;
let trustedOnly = false;
let currentPagePrice = null;
let currentPageDomain = null;
let currentPageUrl = null;
let currentPageTitle = null;

function formatINR(amount) {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text || "";
  return div.innerHTML;
}

function cleanProductTitle(rawTitle) {
  if (!rawTitle) return "";
  let cleaned = rawTitle
    .replace(/\s*\|\s*.*$/, "")
    .replace(/\s*-\s*(Amazon\.in|Flipkart|Myntra|Ajio|Croma).*$/i, "")
    .replace(/\s+/g, " ")
    .trim();

  // Detect alphanumeric model/SKU codes (e.g. SP70040KM01W, WH-1000XM5) while ignoring specs like 5000mAh or 128GB
  const unitSuffix = /(mah|ghz|mhz|mbps|gbps|gb|tb|mb|mm|cm|kg|gm|ml|rpm|hz|hrs|inch|watt|watts)$/i;
  const skuMatches = (cleaned.match(/\b(?=[A-Za-z0-9-]*[A-Za-z])(?=[A-Za-z0-9-]*\d)[A-Za-z0-9-]{6,}\b/g) || [])
    .filter((token) => !unitSuffix.test(token));
  const modelCode = skuMatches.length > 0 ? skuMatches[skuMatches.length - 1] : null;

  const words = cleaned.split(" ");
  if (modelCode && words.length > 6) {
    const prefix = words.slice(0, 4).join(" ");
    return prefix.toLowerCase().includes(modelCode.toLowerCase())
      ? prefix
      : `${prefix} ${modelCode}`;
  }

  if (words.length > 10) {
    return words.slice(0, 10).join(" ");
  }
  return cleaned;
}

// Runs inside the active shopping tab to pull both the product title and live selling price
function extractProductFromDOM() {
  function parsePrice(text) {
    if (!text) return null;
    const cleaned = String(text).replace(/[^\d.]/g, "");
    const num = Math.round(parseFloat(cleaned));
    return Number.isFinite(num) && num >= 50 && num <= 5000000 ? num : null;
  }

  function getTitle() {
    const amazonTitle = document.querySelector("#productTitle")?.innerText?.trim();
    if (amazonTitle) return amazonTitle;

    const myntraBrand = document.querySelector(".pdp-title")?.innerText?.trim();
    const myntraName = document.querySelector(".pdp-name")?.innerText?.trim();
    if (myntraBrand && myntraName) return `${myntraBrand} ${myntraName}`;

    const heading = document.querySelector("h1")?.innerText?.trim();
    if (heading && heading.length > 4) return heading;

    return document.title || "";
  }

  function getPriceFromJsonLd() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const parsed = JSON.parse(script.textContent || "");
        const nodes = Array.isArray(parsed)
          ? parsed
          : parsed["@graph"] || [parsed];
        for (const node of nodes) {
          if (!node || !node.offers) continue;
          const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          const candidate = parsePrice(offer?.price ?? offer?.lowPrice);
          if (candidate) return candidate;
        }
      } catch { }
    }
    return null;
  }

  function getPrice() {
    const host = location.hostname.replace(/^www\./, "");

    if (host.endsWith("amazon.in")) {
      const amazonSelectors = [
        "#corePriceDisplay_desktop_feature_div .priceToPay .a-price-whole",
        "#corePriceDisplay_desktop_feature_div .a-price-whole",
        "#corePrice_feature_div .a-price-whole",
        "#apex_desktop .priceToPay .a-price-whole",
        "#corePriceDisplay_desktop_feature_div .a-price .a-offscreen",
      ];
      for (const sel of amazonSelectors) {
        const val = parsePrice(document.querySelector(sel)?.textContent);
        if (val) return val;
      }
    }

    if (host.endsWith("myntra.com")) {
      const val = parsePrice(
        document.querySelector(".pdp-price strong, .pdp-discount-container .pdp-price")?.textContent
      );
      if (val) return val;
    }

    if (host.endsWith("ajio.com")) {
      const val = parsePrice(document.querySelector(".prod-sp")?.textContent);
      if (val) return val;
    }

    if (host.endsWith("croma.com")) {
      const val = parsePrice(document.querySelector("#pdp-product-price, .amount")?.textContent);
      if (val) return val;
    }

    const ldPrice = getPriceFromJsonLd();
    if (ldPrice) return ldPrice;

    // Fallback for Flipkart & other stores: largest non-strikethrough ₹ price in the top viewport
    const candidates = [];
    const elements = document.querySelectorAll("div, span, p, strong");
    for (const el of elements) {
      if (el.children.length > 0) continue;
      const text = (el.textContent || "").trim();
      if (!/^₹\s?[\d,]+(\.\d{1,2})?$/.test(text)) continue;
      const style = window.getComputedStyle(el);
      if (style.textDecorationLine.includes("line-through")) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.top < 0 || rect.top > 900) continue;
      const fontSize = parseFloat(style.fontSize) || 0;
      const price = parsePrice(text);
      if (price && fontSize >= 18) {
        candidates.push({ price, fontSize, top: rect.top });
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.fontSize - a.fontSize || a.top - b.top);
      return candidates[0].price;
    }

    return null;
  }

  return {
    title: getTitle(),
    price: getPrice(),
  };
}

function showError(message) {
  errorBox.textContent = message;
  errorBox.style.display = "block";
}

function clearError() {
  errorBox.style.display = "none";
}

function isSameStore(storeName, domain) {
  if (!storeName || !domain) return false;
  const base = domain.split(".")[0].toLowerCase();
  return storeName.toLowerCase().includes(base);
}

function renderResults() {
  if (!latestData) return;

  // Build merged offer list; if we scraped a live price on this tab, update or inject this store's live entry
  let offers = latestData.offers.map((offer) => ({ ...offer, is_live_page: false }));

  if (currentPagePrice && currentPageDomain) {
    const existingIdx = offers.findIndex((o) => isSameStore(o.store, currentPageDomain));
    if (existingIdx >= 0) {
      offers[existingIdx] = {
        ...offers[existingIdx],
        price: currentPagePrice,
        price_display: formatINR(currentPagePrice),
        url: currentPageUrl || offers[existingIdx].url,
        is_live_page: true,
      };
    } else {
      offers.push({
        title: currentPageTitle || latestData.product_name,
        store: DOMAIN_STORE_LABELS[currentPageDomain] || currentPageDomain,
        trusted_store: true,
        price: currentPagePrice,
        price_display: formatINR(currentPagePrice),
        url: currentPageUrl || "#",
        is_live_page: true,
      });
    }
  }

  const trustedCount = offers.filter((o) => o.trusted_store).length;
  const visible = trustedOnly ? offers.filter((o) => o.trusted_store) : offers;
  const sorted = [...visible].sort((a, b) => a.price - b.price);

  trustedToggle.textContent = `Trusted Indian Stores (${trustedCount})`;
  trustedToggle.classList.toggle("active", trustedOnly);
  cacheTag.textContent = latestData.cached ? "Instant cache" : "Live scan";
  controlsBar.style.display = "flex";

  if (sorted.length === 0) {
    verdictBox.style.display = "none";
    summaryBox.style.display = "none";
    offersList.innerHTML = "";
    statusBox.textContent = "No matching offers found for this filter.";
    statusBox.style.display = "block";
    return;
  }

  const lowestOffer = sorted[0];
  const highestOffer = sorted[sorted.length - 1];
  const spread = highestOffer.price - lowestOffer.price;

  // Render live-page verdict banner whenever we know the active tab's price
  if (currentPagePrice) {
    const otherStores = sorted.filter((o) => !o.is_live_page);
    const cheapestOther = otherStores[0] || null;

    if (cheapestOther && cheapestOther.price < currentPagePrice) {
      const realSavings = currentPagePrice - cheapestOther.price;
      verdictBox.className = "verdict cheaper";
      verdictTitle.textContent = `Save ${formatINR(realSavings)} at ${cheapestOther.store}`;
      verdictSub.textContent = `This page: ${formatINR(currentPagePrice)} • Lowest found: ${formatINR(cheapestOther.price)}`;
      verdictBox.style.display = "block";
    } else {
      verdictBox.className = "verdict win";
      verdictTitle.textContent = `${formatINR(currentPagePrice)} here — already the lowest!`;
      verdictSub.textContent = cheapestOther
        ? `Next best store: ${cheapestOther.store} at ${formatINR(cheapestOther.price)}`
        : `No cheaper verified listing found across ${latestData.total_scanned} scanned results`;
      verdictBox.style.display = "block";
    }
  } else {
    verdictBox.style.display = "none";
  }

  bestPriceEl.textContent = formatINR(lowestOffer.price);
  savingsTextEl.textContent = spread > 0 ? `Spread: ${formatINR(spread)}` : "Best available";
  summaryMetaEl.textContent = `Lowest at ${lowestOffer.store} • ${sorted.length} matches from ${latestData.total_scanned} scanned`;
  summaryBox.style.display = "block";
  statusBox.style.display = "none";

  offersList.innerHTML = sorted
    .map((offer, index) => {
      const isCheapest = index === 0;
      const diffFromLowest = offer.price - lowestOffer.price;
      let diffLabel = isCheapest ? "Lowest" : `+${formatINR(diffFromLowest)}`;
      let diffClass = isCheapest ? "lowest" : "";

      if (currentPagePrice && !offer.is_live_page && offer.price < currentPagePrice) {
        diffLabel = `Save ${formatINR(currentPagePrice - offer.price)}`;
        diffClass = "save";
      }

      return `
        <a class="offer-card ${isCheapest ? "cheapest" : ""}" href="${escapeHtml(offer.url)}" target="_blank" rel="noopener noreferrer">
          <div class="offer-left">
            <div class="store-row">
              <span class="store-name">${escapeHtml(offer.store)}</span>
              ${offer.is_live_page ? '<span class="pill pill-live">This Page</span>' : ""}
              ${offer.trusted_store ? '<span class="pill pill-verified">Verified</span>' : ""}
              ${isCheapest ? '<span class="pill pill-best">Best</span>' : ""}
            </div>
            <div class="offer-title">${escapeHtml(offer.title)}</div>
          </div>
          <div class="offer-right">
            <div class="offer-price">${formatINR(offer.price)}</div>
            <div class="offer-diff ${diffClass}">${diffLabel}</div>
          </div>
        </a>
      `;
    })
    .join("");
}

async function runCompare(queryText, forceRefresh = false) {
  const query = queryText.trim();
  if (!query) return;

  clearError();
  searchBtn.disabled = true;
  searchBtn.textContent = "...";
  statusBox.textContent = `Scanning Indian stores for "${query}"...`;
  statusBox.style.display = "block";
  offersList.innerHTML = "";
  summaryBox.style.display = "none";
  verdictBox.style.display = "none";

  try {
    const response = await fetch(`${API_BASE}/api/compare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, force_refresh: forceRefresh }),
    });

    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.detail || "API returned an error.");
    }

    latestData = payload;
    renderResults();
  } catch (err) {
    statusBox.style.display = "none";
    showError(
      err instanceof Error
        ? err.message
        : "Cannot reach PriceScout backend. Make sure FastAPI is running on port 8000."
    );
  } finally {
    searchBtn.disabled = false;
    searchBtn.textContent = "Scan";
  }
}

searchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const submitted = queryInput.value.trim().toLowerCase();
  const detected = (currentPageTitle || "").trim().toLowerCase();
  if (!detected || submitted !== detected) {
    currentPagePrice = null;
    currentPageDomain = null;
    siteBadge.textContent = "Manual Search";
  }
  runCompare(queryInput.value, false);
});

trustedToggle.addEventListener("click", () => {
  trustedOnly = !trustedOnly;
  renderResults();
});

refreshBtn.addEventListener("click", () => {
  if (queryInput.value.trim()) {
    runCompare(queryInput.value, true);
  }
});

async function detectActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url || !tab.url.startsWith("http")) return;

    const hostname = new URL(tab.url).hostname.replace(/^www\./, "");
    const matchedDomain = SHOPPING_DOMAINS.find((domain) => hostname.endsWith(domain));

    if (!matchedDomain) {
      siteBadge.textContent = "Manual Search";
      return;
    }

    currentPageDomain = matchedDomain;
    currentPageUrl = tab.url;
    siteBadge.textContent = matchedDomain;

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractProductFromDOM,
    });

    const extracted = results?.[0]?.result || {};
    const rawTitle = extracted.title || tab.title || "";
    const productQuery = cleanProductTitle(rawTitle);

    currentPagePrice = extracted.price || null;
    currentPageTitle = productQuery;

    if (currentPagePrice) {
      siteBadge.textContent = `${matchedDomain} • ${formatINR(currentPagePrice)}`;
    }

    if (productQuery.length >= 3) {
      queryInput.value = productQuery;
      runCompare(productQuery, false);
    }
  } catch {
    siteBadge.textContent = "Manual Search";
  }
}

detectActiveTab();
