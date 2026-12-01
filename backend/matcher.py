import os
import re
from statistics import median
from urllib.parse import quote_plus, urlparse

import httpx
from google import genai
from google.genai import types
from pydantic import BaseModel

SERPER_SHOPPING_URL = "https://google.serper.dev/shopping"
FOREIGN_CURRENCY_SYMBOLS = ("$", "€", "£", "¥")

BLOCKED_STORES = {
    "stockx", "ebay", "ubuy", "desertcart", "dhgate", "aliexpress", "goat",
    "microless", "desidime", "smartprix", "mysmartprice", "cashkaro",
    "pricehistory", "buyhatke", "91mobiles", "gadgets360", "grabon", "coupondunia"
}

TRUSTED_INDIAN_STORES = {
    "amazon", "flipkart", "croma", "reliance digital", "vijay sales",
    "tata cliq", "myntra", "ajio", "nykaa", "jiomart", "shoppers stop",
    "sony", "apple", "samsung", "zepto", "blinkit", "headphone zone",
    "sangeetha", "poorvika", "lotus electronics"
}


class MatchDecision(BaseModel):
    normalized_name: str
    matched_indices: list[int]


def extract_query_from_input(raw_input: str) -> str:
    text = raw_input.strip()
    if not text.startswith(("http://", "https://")):
        return text

    path_parts = [part for part in urlparse(text).path.split("/") if part]
    ignored = {"dp", "gp", "product", "p", "itm", "buy", "s", "shop"}

    slug_candidates = [
        part for part in path_parts
        if part.lower() not in ignored and not part.isdigit() and len(part) > 4
    ]
    if not slug_candidates:
        return text

    best_slug = max(slug_candidates, key=len)
    cleaned = re.sub(r"[-_+]+", " ", best_slug)
    cleaned = re.sub(r"\b[A-Z0-9]{10}\b", "", cleaned)
    return " ".join(cleaned.split())


def parse_inr_price(price_text: str | None) -> float | None:
    if not price_text:
        return None
    if any(symbol in price_text for symbol in FOREIGN_CURRENCY_SYMBOLS):
        return None

    numeric_text = re.sub(r"[^\d.]", "", price_text)
    if not numeric_text:
        return None

    try:
        value = float(numeric_text)
        return value if value > 0 else None
    except ValueError:
        return None


def is_trusted_indian_store(store_name: str) -> bool:
    lower_name = store_name.lower()
    return any(trusted in lower_name for trusted in TRUSTED_INDIAN_STORES)


def is_blocked_store(store_name: str) -> bool:
    lower_name = store_name.lower()
    return any(blocked in lower_name for blocked in BLOCKED_STORES)


def build_offer_url(item: dict, title: str, store: str) -> str:
    direct_url = (
        item.get("link")
        or item.get("productLink")
        or item.get("url")
        or ""
    ).strip()
    if direct_url.startswith(("http://", "https://")):
        return direct_url

    search_terms = quote_plus(f"{title} {store} buy India")
    return f"https://www.google.com/search?q={search_terms}"


def fetch_shopping_results(query: str) -> list[dict]:
    api_key = os.environ.get("SERPER_API_KEY")
    if not api_key:
        raise RuntimeError("SERPER_API_KEY is missing in .env")

    response = httpx.post(
        SERPER_SHOPPING_URL,
        headers={"X-API-KEY": api_key, "Content-Type": "application/json"},
        json={"q": normalize_search_query(query), "gl": "in", "hl": "en", "num": 30},
        timeout=15.0,
    )
    response.raise_for_status()
    raw_items = response.json().get("shopping", [])

    candidates = []
    for item in raw_items:
        store = item.get("source", "Unknown Store").strip()
        if is_blocked_store(store):
            continue

        price_value = parse_inr_price(item.get("price"))
        if price_value is None:
            continue

        title = item.get("title", "").strip()
        candidates.append({
            "title": title,
            "store": store,
            "trusted_store": is_trusted_indian_store(store),
            "price": round(price_value),
            "price_display": f"₹{round(price_value):,}",
            "url": build_offer_url(item, title, store),
            "image_url": item.get("imageUrl", ""),
            "rating": item.get("rating"),
            "rating_count": item.get("ratingCount"),
            "delivery": item.get("delivery", ""),
        })

    return candidates


def remove_price_outliers(offers: list[dict]) -> list[dict]:
    if len(offers) < 3:
        return offers

    med = median(item["price"] for item in offers)
    filtered = [item for item in offers if (0.45 * med) <= item["price"] <= (1.8 * med)]
    return filtered or offers


SERPER_SEARCH_URL = "https://google.serper.dev/search"
FALLBACK_MODELS = ("gemini-2.5-flash", "gemini-2.5-flash-lite")

ORGANIC_STORE_DOMAINS = {
    "flipkart.com": "Flipkart",
    "myntra.com": "Myntra",
    "ajio.com": "AJIO",
    "tatacliq.com": "Tata CLiQ",
    "croma.com": "Croma",
    "reliancedigital.in": "Reliance Digital",
    "vijaysales.com": "Vijay Sales",
    "amazon.in": "Amazon.in",
}

SKU_PREFIX_RE = re.compile(
    r"^(?:men|women|mens|womens|boys|girls|kids|unisex|for|with|color|colour|"
    r"size|model|pack|set|blue|black|white|silver|gold|brown|green|red|grey|gray)-+",
    re.IGNORECASE,
)
UNIT_TOKEN_RE = re.compile(r"^\d+(?:gb|tb|mb|mah|hz|mp|mm|cm|kg|ml|wh|w)$", re.IGNORECASE)
PRICE_REGEX = re.compile(r"(?:₹|Rs\.?|INR)\s*([0-9][0-9,]*(?:\.\d{1,2})?)", re.IGNORECASE)
FOREIGN_MARKERS = ("$", "€", "£", "¥", "usd", "eur", "gbp", "aed")
BAD_PRICE_CONTEXT = (
    "emi", "cashback", "save ", "saving", "extra off", "bank offer",
    "coupon", "voucher", "shipping", "delivery", "per month", "/month",
    "upto", "up to", "worth", "mrp", "m.r.p", "discount", "off on",
)
SKIP_URL_PATTERNS = ("/search?", "/s?k=", "/pr?sid=", "?q=", "&q=")

ACCESSORY_KEYWORDS = {
    "case", "cover", "pouch", "cable", "charger", "adapter", "earpad",
    "earpads", "cushion", "tempered", "screen guard", "protector",
    "strap", "band", "refurbished", "renewed", "pre-owned", "used",
}

STOP_WORDS = {"for", "with", "and", "the", "men", "women", "buy", "online", "india", "new"}


def _clean_sku_token(word: str) -> str:
    stripped = word.strip("()[]{}.,;:|")
    return SKU_PREFIX_RE.sub("", stripped)


def _extract_strong_skus(text: str) -> list[str]:
    skus: list[str] = []
    seen: set[str] = set()
    for raw_word in text.split():
        cleaned = _clean_sku_token(raw_word)
        alnum = re.sub(r"[^A-Za-z0-9]", "", cleaned)
        if (
            len(alnum) >= 6
            and not UNIT_TOKEN_RE.match(alnum)
            and len(re.findall(r"[A-Za-z]", alnum)) >= 2
            and len(re.findall(r"\d", alnum)) >= 2
        ):
            key = cleaned.lower()
            if key not in seen:
                seen.add(key)
                skus.append(cleaned)
    return skus


def normalize_search_query(query: str) -> str:
    if not query or query.startswith(("http://", "https://")):
        return query
    cleaned_words = [_clean_sku_token(w) for w in query.split()]
    cleaned_words = [w for w in cleaned_words if w]
    if len(cleaned_words) <= 10:
        return " ".join(cleaned_words)

    joined = " ".join(cleaned_words)
    skus = _extract_strong_skus(joined)
    if skus:
        head_words = cleaned_words[:4]
        extras = [s for s in skus if s.lower() not in {h.lower() for h in head_words}]
        return " ".join(head_words + extras[:2])
    return " ".join(cleaned_words[:10])


def _build_organic_query(query: str) -> str:
    skus = _extract_strong_skus(query)
    words = query.split()
    if skus:
        brand_words = [w for w in words if w.lower() != skus[0].lower()][:2]
        return " ".join(brand_words + [skus[0]])
    return " ".join(words[:6])


def _extract_inr_price(item: dict) -> int | None:
    currency = str(item.get("currency") or "").strip().lower()
    if currency and any(m in currency for m in FOREIGN_MARKERS):
        return None

    direct_price = item.get("price")
    if direct_price is not None:
        try:
            val = int(round(float(str(direct_price).replace(",", ""))))
            if 50 <= val <= 5_000_000:
                return val
        except ValueError:
            pass

    price_range = str(item.get("priceRange") or "")
    if price_range and not any(m in price_range.lower() for m in FOREIGN_MARKERS):
        m = PRICE_REGEX.search(price_range)
        if m:
            val = int(round(float(m.group(1).replace(",", ""))))
            if 50 <= val <= 5_000_000:
                return val

    extra_bad_context = BAD_PRICE_CONTEXT + ("online at", "buy at")
    text = f"{item.get('title', '')}. {item.get('snippet', '')}"
    valid_prices: list[int] = []
    for m in PRICE_REGEX.finditer(text):
        prefix = text[max(0, m.start() - 25):m.start()].lower()
        prefix = re.split(r"[.|·•;\n]", prefix)[-1]
        if any(bad in prefix for bad in extra_bad_context):
            continue
        val = int(round(float(m.group(1).replace(",", ""))))
        if 50 <= val <= 5_000_000:
            valid_prices.append(val)

    return min(valid_prices) if valid_prices else None


def _fetch_page_price(url: str) -> int | None:
    try:
        resp = httpx.get(
            url,
            headers={
                "User-Agent": (
                    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
                ),
                "Accept-Language": "en-IN,en;q=0.9",
            },
            follow_redirects=True,
            timeout=2.5,
        )
        if resp.status_code != 200:
            return None
        html = resp.text
        for pattern in (
            r'"discounted"\s*:\s*(\d{2,7})',
            r'"discountedPrice"\s*:\s*(\d{2,7})',
            r'"lowPrice"\s*:\s*"?(\d{2,7})(?:\.\d+)?"?',
            r'"price"\s*:\s*"?(\d{2,7})(?:\.\d+)?"?',
        ):
            m = re.search(pattern, html)
            if m:
                val = int(m.group(1))
                if 50 <= val <= 5_000_000:
                    return val
    except Exception:
        return None
    return None


def _build_organic_candidate(
    template: dict | None, title: str, store: str, price: int, url: str
) -> dict:
    item: dict = {}
    if template:
        for k, v in template.items():
            if isinstance(v, str):
                item[k] = ""
            elif isinstance(v, bool):
                item[k] = False
            else:
                item[k] = None
    else:
        item = {
            "image": "",
            "image_url": "",
            "thumbnail": "",
            "rating": None,
            "rating_count": None,
            "delivery": "",
        }
    item.update(
        {
            "title": title,
            "store": store,
            "trusted_store": True,
            "price": price,
            "price_display": f"₹{price:,}",
            "url": url,
        }
    )
    return item


def _fetch_organic_fallback(
    query: str,
    existing_stores: set[str],
    template: dict | None,
    ref_prices: list[int | float],
) -> list[dict]:
    serper_key = os.environ.get("SERPER_API_KEY")
    if not serper_key:
        return []

    missing_names = [
        label.lower().split()[0]
        for label in ORGANIC_STORE_DOMAINS.values()
        if not any(label.lower().split()[0] in s for s in existing_stores)
    ]
    if not missing_names:
        return []

    base_query = _build_organic_query(query)
    store_hint = " OR ".join(missing_names[:4])
    search_q = f"{base_query} ({store_hint})"

    try:
        resp = httpx.post(
            SERPER_SEARCH_URL,
            headers={"X-API-KEY": serper_key, "Content-Type": "application/json"},
            json={"q": search_q, "gl": "in", "hl": "en", "num": 15},
            timeout=8.0,
        )
        resp.raise_for_status()
        organic_results = resp.json().get("organic", [])
    except Exception as exc:
        print(f"[PriceScout] Organic fallback skipped ({exc})")
        return []

    skus = [s.lower() for s in _extract_strong_skus(query)]
    query_lower = query.lower()
    blocked_words = [kw for kw in ACCESSORY_KEYWORDS if kw not in query_lower]
    query_tokens = [
        t for t in re.findall(r"[a-z0-9]+", query_lower)
        if len(t) >= 2 and t not in STOP_WORDS
    ]
    ref_median = median(ref_prices) if ref_prices else None

    found: list[dict] = []
    page_checks = 0
    for item in organic_results:
        link = item.get("link") or ""
        title = (item.get("title") or "").strip()
        snippet = item.get("snippet") or ""
        if not link or not title:
            continue
        if any(pat in link.lower() for pat in SKIP_URL_PATTERNS):
            continue

        host = urlparse(link).netloc.lower().replace("www.", "")
        store_label = next(
            (label for dom, label in ORGANIC_STORE_DOMAINS.items() if host.endswith(dom)),
            None,
        )
        if not store_label:
            continue

        combined = f"{title} {snippet} {link}".lower()
        if any(re.search(rf"\b{re.escape(kw)}\b", title.lower()) for kw in blocked_words):
            continue

        if skus:
            if not any(sku in combined for sku in skus):
                continue
        elif query_tokens:
            hits = sum(1 for tok in query_tokens if tok in combined)
            if hits < max(2, int(len(query_tokens) * 0.55)):
                continue

        clean_link = re.sub(r"(flipkart\.com)/[a-z]{2}/", r"\1/", link)
        price = _extract_inr_price(item)
        if not price and page_checks < 2:
            page_checks += 1
            price = _fetch_page_price(clean_link)
        if not price:
            continue
        if ref_median and (price < ref_median * 0.35 or price > ref_median * 2.5):
            continue

        found.append(_build_organic_candidate(template, title, store_label, price, clean_link))

    return found


def _fallback_keyword_match(query: str, candidates: list[dict]) -> list[dict]:
    query_lower = query.lower()
    blocked_words = [kw for kw in ACCESSORY_KEYWORDS if kw not in query_lower]
    query_tokens = [
        t for t in re.findall(r"[a-z0-9]+", query_lower)
        if len(t) >= 2 and t not in STOP_WORDS
    ]
    if not query_tokens:
        return candidates

    min_hits = max(1, min(2, len(query_tokens)))
    matched = []
    for item in candidates:
        title_lower = item["title"].lower()
        if any(re.search(rf"\b{re.escape(kw)}\b", title_lower) for kw in blocked_words):
            continue
        hits = sum(1 for token in query_tokens if token in title_lower)
        if hits >= min_hits:
            matched.append(item)

    return matched or candidates


def filter_exact_matches(query: str, candidates: list[dict]) -> tuple[str, list[dict]]:
    clean_query = normalize_search_query(query)
    api_key = os.environ.get("GEMINI_API_KEY")

    normalized_name = clean_query
    matched: list[dict] | None = None

    if candidates:
        listing_lines = [
            f"[{index}] {item['title']} | Store: {item['store']} | Price: ₹{item['price']:,}"
            for index, item in enumerate(candidates)
        ]

        prompt = (
            f"User is looking to buy: {clean_query}\n\n"
            "From the shopping listings below, select ONLY the indices that match the exact same "
            "main product (same brand, model, and storage/size variant if specified).\n"
            "Strictly EXCLUDE accessories (cases, covers, cables, earpads, tempered glass), "
            "different generations/models, and clearly refurbished, pre-owned, or used items unless requested.\n"
            "Also return a clean normalized_name for the product.\n\n"
            + "\n".join(listing_lines)
        )

        if api_key:
            client = genai.Client(
                api_key=api_key,
                http_options=types.HttpOptions(api_version="v1beta"),
            )
            for model_name in FALLBACK_MODELS:
                try:
                    response = client.models.generate_content(
                        model=model_name,
                        contents=prompt,
                        config=types.GenerateContentConfig(
                            response_mime_type="application/json",
                            response_schema=MatchDecision,
                            temperature=0,
                        ),
                    )
                    decision = MatchDecision.model_validate_json(response.text)
                    valid_indices = [i for i in decision.matched_indices if 0 <= i < len(candidates)]
                    normalized_name = decision.normalized_name
                    matched = [candidates[i] for i in valid_indices]
                    break
                except Exception as exc:
                    print(f"[PriceScout] {model_name} unavailable ({exc}); trying fallback...")

        if matched is None:
            matched = _fallback_keyword_match(clean_query, candidates)
    else:
        matched = []

    trusted_matched_stores = {
        item["store"].lower() for item in matched if item.get("trusted_store")
    }
    if len(trusted_matched_stores) < 4:
        template = candidates[0] if candidates else None
        ref_prices = [item["price"] for item in matched if item.get("price")]
        organic_items = _fetch_organic_fallback(
            query=clean_query,
            existing_stores=trusted_matched_stores,
            template=template,
            ref_prices=ref_prices,
        )
        matched.extend(organic_items)

    best_per_store: dict[str, dict] = {}
    for item in matched:
        store_key = item["store"].lower()
        if store_key not in best_per_store or item["price"] < best_per_store[store_key]["price"]:
            best_per_store[store_key] = item

    cleaned_offers = remove_price_outliers(list(best_per_store.values()))
    sorted_offers = sorted(cleaned_offers, key=lambda x: x["price"])
    return normalized_name, sorted_offers