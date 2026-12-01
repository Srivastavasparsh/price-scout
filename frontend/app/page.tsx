/* eslint-disable @next/next/no-img-element */
"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000"
).replace(/\/$/, "");

interface Offer {
  title: string;
  store: string;
  trusted_store: boolean;
  price: number;
  price_display?: string;
  url: string;
  image?: string | null;
  image_url?: string | null;
  thumbnail?: string | null;
  rating?: number | null;
  rating_count?: number | null;
  delivery?: string | null;
}

interface CompareResponse {
  product_name: string;
  cached: boolean;
  total_scanned: number;
  offers: Offer[];
}

const SAMPLE_SEARCHES = [
  "Sonata Poze SP70040KM01W",
  "Sony WH-1000XM5",
  "Apple AirPods Pro 2",
  "Nike Air Force 1",
];

const SUPPORTED_STORES = [
  "Amazon.in",
  "Flipkart",
  "Myntra",
  "Tata CLiQ",
  "AJIO",
  "Croma",
  "Reliance Digital",
];

const KEYWORD_RULES = [
  {
    step: "01",
    title: "Include the Model or SKU Code",
    desc: "Amazon, Flipkart, and Myntra rewrite product titles differently. Including the exact model number locks onto the exact same item across every store.",
    example: "Sonata Poze SP70040KM01W",
  },
  {
    step: "02",
    title: "Specify Storage, Size, or Generation",
    desc: "For phones, earbuds, and gadgets, add the exact variant so 128GB listings aren't mixed with 256GB or older generations.",
    example: "iPhone 15 128GB",
  },
  {
    step: "03",
    title: "Drop Generic Filler Words",
    desc: "Skip phrases like 'best', 'cheap', 'under 2000', 'original', or 'for men online'. Clean Brand + Product + Model gives far cleaner matches.",
    example: "Casio G-Shock GA-2100",
  },
  {
    step: "04",
    title: "Paste a Store Title or Product Link",
    desc: "Already browsing Amazon or Flipkart? Copy the product title or URL straight into the bar—PriceScout strips extra clutter automatically.",
    example: "Sony WH-1000XM5",
  },
];

const SEARCH_COMPARISONS = [
  {
    weak: "blue metal strap watch for men",
    strong: "Sonata Poze SP70040KM01W",
    reason: "Matches exact dial & strap across Amazon, Flipkart & Myntra",
  },
  {
    weak: "best sony noise cancelling headphones",
    strong: "Sony WH-1000XM5",
    reason: "Filters out XM4, CH720N, and replacement earpads",
  },
  {
    weak: "apple iphone 15 cheap india",
    strong: "Apple iPhone 15 128GB",
    reason: "Locks storage tier and removes cases & screen guards",
  },
];

function formatINR(amount: number): string {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

function getStoreBadgeStyle(store: string): { bg: string; text: string; letter: string } {
  const s = store.toLowerCase();
  if (s.includes("amazon")) return { bg: "bg-amber-50 border-amber-200", text: "text-amber-700", letter: "A" };
  if (s.includes("flipkart")) return { bg: "bg-blue-50 border-blue-200", text: "text-blue-700", letter: "F" };
  if (s.includes("myntra")) return { bg: "bg-pink-50 border-pink-200", text: "text-pink-700", letter: "M" };
  if (s.includes("tata")) return { bg: "bg-purple-50 border-purple-200", text: "text-purple-700", letter: "T" };
  if (s.includes("ajio")) return { bg: "bg-stone-100 border-stone-300", text: "text-stone-700", letter: "AJ" };
  if (s.includes("croma")) return { bg: "bg-teal-50 border-teal-200", text: "text-teal-700", letter: "C" };
  if (s.includes("reliance")) return { bg: "bg-red-50 border-red-200", text: "text-red-700", letter: "R" };
  return {
    bg: "bg-stone-100 border-stone-200",
    text: "text-stone-600",
    letter: (store.trim()[0] || "S").toUpperCase(),
  };
}

export default function HomePage() {
  const [query, setQuery] = useState("");
  const [data, setData] = useState<CompareResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [slowWake, setSlowWake] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trustedOnly, setTrustedOnly] = useState(false);
  const resultsRef = useRef<HTMLElement | null>(null);

  // Silently wake up the backend on page load (helps with free-tier cold starts)
  useEffect(() => {
    fetch(`${API_BASE}/health`).catch(() => { });
  }, []);

  async function runCompare(searchText: string, forceRefresh = false) {
    const trimmed = searchText.trim();
    if (!trimmed) return;

    setQuery(trimmed);
    setLoading(true);
    setSlowWake(false);
    setError(null);

    const wakeTimer = window.setTimeout(() => setSlowWake(true), 5500);

    try {
      const response = await fetch(`${API_BASE}/api/compare`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: trimmed, force_refresh: forceRefresh }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.detail || "Could not complete price comparison.");
      }

      setData(payload);
      window.setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to reach the PriceScout server. Please try again in a moment."
      );
    } finally {
      window.clearTimeout(wakeTimer);
      setLoading(false);
      setSlowWake(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    runCompare(query, false);
  }

  const { visibleOffers, trustedCount, lowestOffer, highestOffer, savings } = useMemo(() => {
    if (!data) {
      return {
        visibleOffers: [] as Offer[],
        trustedCount: 0,
        lowestOffer: null as Offer | null,
        highestOffer: null as Offer | null,
        savings: 0,
      };
    }
    const tCount = data.offers.filter((o) => o.trusted_store).length;
    const filtered = trustedOnly
      ? data.offers.filter((o) => o.trusted_store)
      : data.offers;
    const sorted = [...filtered].sort((a, b) => a.price - b.price);
    const low = sorted[0] ?? null;
    const high = sorted[sorted.length - 1] ?? null;
    return {
      visibleOffers: sorted,
      trustedCount: tCount,
      lowestOffer: low,
      highestOffer: high,
      savings: low && high ? Math.max(0, high.price - low.price) : 0,
    };
  }, [data, trustedOnly]);

  const filteredOutCount = data
    ? Math.max(0, data.total_scanned - data.offers.length)
    : 0;

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-stone-900 selection:bg-[#C85A32]/15 selection:text-[#C85A32]">
      {/* Sticky Minimal Navbar */}
      <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-[#FAF7F2]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={() => {
              setData(null);
              setError(null);
              setQuery("");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className="flex items-center gap-2 text-left"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#C85A32] text-sm font-bold text-white shadow-sm">
              P
            </span>
            <span className="text-lg font-bold tracking-tight text-stone-900">
              Price<span className="text-[#C85A32]">Scout</span>
            </span>
            <span className="hidden rounded-full border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-medium text-stone-500 sm:inline-block">
              India Beta
            </span>
          </button>

          <nav className="flex items-center gap-2 sm:gap-4">
            <a
              href="#search-guide"
              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-stone-600 transition hover:bg-stone-200/60 hover:text-stone-900 sm:text-sm"
            >
              Search Guide
            </a>
            <a
              href="#examples"
              className="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-xs transition hover:border-[#C85A32]/40 hover:text-[#C85A32] sm:text-sm"
            >
              Tips & Keywords
            </a>
            <a
              href="https://linkedin.com/in/srivastavasparsh"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center gap-1 rounded-full border border-stone-200 bg-stone-100 px-3 py-1.5 text-xs font-medium text-stone-600 transition hover:border-[#C85A32]/40 hover:bg-amber-50 hover:text-[#C85A32]"
            >
              Built by <span className="font-semibold text-stone-900">Sparsh Srivastava</span>
            </a>
          </nav>
        </div>
      </header>

      {/* Hero Section with Studio Background Image */}
      <section className="relative overflow-hidden border-b border-stone-200/80">
        {/* Background Image Layer */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-55"
          style={{ backgroundImage: "url('/hero-bg.png')" }}
        />
        {/* Soft Editorial Radial + Vertical Fade so center text stays crystal clear */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(250,247,242,0.92)_0%,rgba(250,247,242,0.72)_58%,rgba(250,247,242,0.5)_100%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#FAF7F2] to-transparent"
        />

        <div className="relative mx-auto max-w-4xl px-4 pb-14 pt-12 text-center sm:px-6 sm:pb-16 sm:pt-16">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-stone-200/90 bg-white/90 px-3.5 py-1 text-xs font-semibold text-stone-700 shadow-xs backdrop-blur-xs">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            AI-Verified Indian Price Comparison
          </div>

          <h1 className="mx-auto max-w-2xl text-3xl font-extrabold tracking-tight text-stone-900 sm:text-5xl sm:leading-[1.12]">
            Compare real prices across{" "}
            <span className="text-[#C85A32]">Indian stores</span> in seconds.
          </h1>

          <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-stone-600 sm:text-base">
            Enter a product name, model code, or store link. PriceScout scans major Indian
            retailers and filters out accessories, refurbished listings, and mismatches.
          </p>

          {/* Search Form */}
          <form
            onSubmit={handleSubmit}
            className="mx-auto mt-8 max-w-2xl rounded-2xl border border-stone-200/90 bg-white/95 p-2 shadow-lg shadow-stone-900/5 backdrop-blur-md"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex flex-1 items-center">
                <svg
                  className="pointer-events-none absolute left-3.5 h-5 w-5 text-stone-400"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M21 21l-4.35-4.35m1.85-5.15a7 7 0 11-14 0 7 7 0 0114 0z"
                  />
                </svg>
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Try 'Sonata Poze SP70040KM01W' or 'Sony WH-1000XM5'..."
                  className="h-12 w-full rounded-xl bg-transparent pl-11 pr-9 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none sm:text-base"
                />
                {query && !loading && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className="absolute right-2.5 flex h-6 w-6 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                  >
                    ×
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={loading || !query.trim()}
                className="flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#C85A32] px-6 text-sm font-semibold text-white shadow-xs transition hover:bg-[#B24D28] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    Scanning...
                  </>
                ) : (
                  "Compare Prices"
                )}
              </button>
            </div>
          </form>

          {slowWake && loading && (
            <p className="mt-3 text-xs font-medium text-stone-500">
              Waking up the live scanner server—first search can take a few extra seconds...
            </p>
          )}

          {/* 1-Tap Demo Queries */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <span className="text-xs font-medium text-stone-500">Try instant demo:</span>
            {SAMPLE_SEARCHES.map((sample) => (
              <button
                key={sample}
                type="button"
                disabled={loading}
                onClick={() => runCompare(sample, false)}
                className="rounded-full border border-stone-200/90 bg-white/90 px-3 py-1 text-xs font-medium text-stone-700 transition hover:border-[#C85A32]/50 hover:bg-white hover:text-[#C85A32] disabled:opacity-50"
              >
                {sample}
              </button>
            ))}
          </div>

          {/* Supported Stores Strip */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] font-medium uppercase tracking-wider text-stone-400">
            {SUPPORTED_STORES.map((store) => (
              <span key={store}>{store}</span>
            ))}
          </div>
        </div>
      </section>

      {/* Main Content Container */}
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
        {/* Error Banner */}
        {error && (
          <div className="mb-8 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <p className="font-semibold">Couldn&apos;t fetch prices right now</p>
            <p className="mt-1 text-xs text-red-700/90">{error}</p>
          </div>
        )}

        {/* Loading Skeleton */}
        {loading && !data && (
          <div className="mb-12 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-24 animate-pulse rounded-2xl border border-stone-200 bg-white p-5"
                />
              ))}
            </div>
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-2xl border border-stone-200 bg-white p-5"
              />
            ))}
          </div>
        )}

        {/* Comparison Results */}
        {data && (
          <section ref={resultsRef} className="mb-14 scroll-mt-20">
            {/* Results Header */}
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-xl font-bold tracking-tight text-stone-900 sm:text-2xl">
                    {data.product_name}
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${data.cached
                      ? "bg-amber-100/80 text-amber-800"
                      : "bg-emerald-100/80 text-emerald-800"
                      }`}
                  >
                    {data.cached ? "⚡ Instant Cache" : "● Live Scan"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-stone-500 sm:text-sm">
                  Scanned {data.total_scanned} listings and filtered out{" "}
                  <span className="font-semibold text-stone-700">{filteredOutCount}</span>{" "}
                  accessories or mismatches.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTrustedOnly((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${trustedOnly
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                    : "border-stone-200 bg-white text-stone-700 hover:border-stone-300"
                    }`}
                >
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                  </svg>
                  Trusted Indian Stores ({trustedCount})
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => runCompare(query || data.product_name, true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 transition hover:border-[#C85A32]/50 hover:text-[#C85A32] disabled:opacity-50"
                >
                  <svg
                    className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                    />
                  </svg>
                  Live Refresh
                </button>
              </div>
            </div>

            {/* 3 Summary Stat Cards */}
            {lowestOffer && (
              <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/45 p-5">
                  <p className="text-xs font-medium text-stone-500">Lowest Price Found</p>
                  <p className="mt-1.5 text-3xl font-extrabold tracking-tight text-emerald-700">
                    {formatINR(lowestOffer.price)}
                  </p>
                  <p className="mt-1 text-xs font-medium text-emerald-800/80">
                    Available at {lowestOffer.store}
                  </p>
                </div>

                <div className="rounded-2xl border border-stone-200 bg-white p-5">
                  <p className="text-xs font-medium text-stone-500">Potential Savings</p>
                  <p className="mt-1.5 text-3xl font-extrabold tracking-tight text-[#C85A32]">
                    {formatINR(savings)}
                  </p>
                  <p className="mt-1 text-xs text-stone-500">
                    {highestOffer && savings > 0
                      ? `Highest listing: ${formatINR(highestOffer.price)}`
                      : "Best single-store price"}
                  </p>
                </div>

                <div className="rounded-2xl border border-stone-200 bg-white p-5">
                  <p className="text-xs font-medium text-stone-500">Exact Product Matches</p>
                  <p className="mt-1.5 text-3xl font-extrabold tracking-tight text-stone-900">
                    {visibleOffers.length}
                    <span className="ml-1.5 text-sm font-medium text-stone-400">
                      / {data.total_scanned} scanned
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-stone-500">
                    {trustedOnly ? "Filtered to trusted Indian stores" : "All matched online stores"}
                  </p>
                </div>
              </div>
            )}

            {/* Offers List */}
            {visibleOffers.length === 0 ? (
              <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
                <p className="text-base font-semibold text-stone-800">
                  No exact matches found for this search.
                </p>
                <p className="mt-1.5 text-sm text-stone-500">
                  Try adding the exact model number or removing extra words—check the Search Guide below.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {visibleOffers.map((offer, index) => {
                  const isBest = index === 0;
                  const diff = lowestOffer ? offer.price - lowestOffer.price : 0;
                  const badge = getStoreBadgeStyle(offer.store);
                  const thumb = offer.image || offer.image_url || offer.thumbnail;

                  return (
                    <div
                      key={`${offer.store}-${index}`}
                      className={`flex flex-col justify-between gap-4 rounded-2xl border p-4 transition sm:flex-row sm:items-center sm:p-5 ${isBest
                        ? "border-emerald-300 bg-emerald-50/35 shadow-sm"
                        : "border-stone-200 bg-white hover:border-stone-300"
                        }`}
                    >
                      <div className="flex min-w-0 items-center gap-4">
                        <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-stone-200/80 bg-white p-1.5">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={offer.title}
                              className="h-full w-full object-contain"
                            />
                          ) : (
                            <span
                              className={`flex h-10 w-10 items-center justify-center rounded-lg border text-sm font-bold ${badge.bg} ${badge.text}`}
                            >
                              {badge.letter}
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex h-5 min-w-5 items-center justify-center rounded border px-1 text-[10px] font-bold ${badge.bg} ${badge.text}`}
                            >
                              {badge.letter}
                            </span>
                            <span className="text-sm font-bold text-stone-900 sm:text-base">
                              {offer.store}
                            </span>
                            {offer.trusted_store && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                ✓ Verified
                              </span>
                            )}
                            {isBest && (
                              <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                                Best Price
                              </span>
                            )}
                          </div>

                          <p className="mt-1 line-clamp-1 text-xs text-stone-600 sm:text-sm">
                            {offer.title}
                          </p>

                          {offer.rating && (
                            <p className="mt-1 text-xs font-medium text-stone-500">
                              <span className="text-amber-500">★</span> {offer.rating}
                              {offer.rating_count ? ` (${offer.rating_count} reviews)` : ""}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-4 border-t border-stone-200/70 pt-3 sm:flex-col sm:items-end sm:justify-center sm:gap-2 sm:border-t-0 sm:pt-0">
                        <div className="sm:text-right">
                          <div className="text-xl font-extrabold tracking-tight text-stone-900 sm:text-2xl">
                            {formatINR(offer.price)}
                          </div>
                          <div
                            className={`text-xs font-medium ${isBest ? "text-emerald-700" : "text-stone-500"
                              }`}
                          >
                            {isBest ? "Lowest available" : `+${formatINR(diff)} more`}
                          </div>
                        </div>

                        <a
                          href={offer.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${isBest
                            ? "bg-[#C85A32] text-white hover:bg-[#B24D28]"
                            : "border border-stone-200 bg-stone-50 text-stone-800 hover:border-stone-300 hover:bg-stone-100"
                            }`}
                        >
                          View Deal
                          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                          </svg>
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Written Search Guide Section */}
        <section id="search-guide" className="scroll-mt-20">
          <div className="mb-6 flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#C85A32]">
                Smart Search Guide
              </p>
              <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
                How to get accurate cross-store prices
              </h2>
            </div>
            <p className="max-w-md text-xs text-stone-500 sm:text-sm">
              E-commerce sites list the same product under different titles. Keep these 4
              keyword habits in mind for the cleanest results.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {KEYWORD_RULES.map((rule) => (
              <div
                key={rule.step}
                className="flex flex-col justify-between rounded-2xl border border-stone-200/90 bg-white p-5 shadow-xs"
              >
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#C85A32]/10 text-xs font-bold text-[#C85A32]">
                      {rule.step}
                    </span>
                    <h3 className="text-base font-bold text-stone-900">{rule.title}</h3>
                  </div>
                  <p className="mt-2.5 text-sm leading-relaxed text-stone-600">{rule.desc}</p>
                </div>

                <div className="mt-4 flex items-center justify-between rounded-xl bg-[#FAF7F2] px-3.5 py-2.5">
                  <span className="truncate font-mono text-xs text-stone-700">
                    {rule.example}
                  </span>
                  <button
                    type="button"
                    onClick={() => runCompare(rule.example, false)}
                    className="ml-3 shrink-0 text-xs font-semibold text-[#C85A32] hover:underline"
                  >
                    Try →
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Keyword Cheat Sheet: Avoid vs Use */}
        <section id="examples" className="mt-10 scroll-mt-20">
          <div className="overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-xs">
            <div className="border-b border-stone-200/80 bg-stone-50/70 px-5 py-4">
              <h3 className="text-base font-bold text-stone-900">
                Keyword Cheat Sheet: What to type vs. what to skip
              </h3>
              <p className="mt-0.5 text-xs text-stone-500">
                Click any recommended search on the right to see it live.
              </p>
            </div>

            <div className="divide-y divide-stone-200/70">
              {SEARCH_COMPARISONS.map((row) => (
                <div
                  key={row.strong}
                  className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-12 sm:items-center sm:px-5"
                >
                  <div className="sm:col-span-4">
                    <span className="mb-1 inline-block text-[10px] font-bold uppercase tracking-wider text-red-500 sm:hidden">
                      Avoid
                    </span>
                    <p className="flex items-center gap-2 text-xs text-stone-500 line-through decoration-red-300 sm:text-sm">
                      <span className="text-red-500 no-underline">✕</span>
                      {row.weak}
                    </p>
                  </div>

                  <div className="sm:col-span-4">
                    <button
                      type="button"
                      onClick={() => runCompare(row.strong, false)}
                      className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-left text-xs font-semibold text-emerald-900 transition hover:border-emerald-400 hover:bg-emerald-50 sm:text-sm"
                    >
                      <span className="text-emerald-600">✓</span>
                      {row.strong}
                    </button>
                  </div>

                  <div className="text-xs text-stone-500 sm:col-span-4">
                    {row.reason}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
        <footer className="mt-16 border-t border-stone-200/80 bg-[#FAF7F2]">
          <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-3 px-4 py-6 text-xs text-stone-500 sm:flex-row sm:px-6">
            <p>
              Built by{" "}
              <a
                href="https://srivastavasparsh.github.io/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-stone-800 transition hover:text-[#C85A32]"
              >
                Sparsh Srivastava
              </a>{" "}
              • AI-Verified Indian Price Comparison
            </p>
            <div className="flex items-center gap-4 font-medium">
              <a
                href="https://github.com/Srivastavasparsh"
                target="_blank"
                rel="noopener noreferrer"
                className="transition hover:text-stone-900"
              >
                GitHub
              </a>
              <a
                href="https://linkedin.com/in/srivastavasparsh"
                target="_blank"
                rel="noopener noreferrer"
                className="transition hover:text-stone-900"
              >
                LinkedIn
              </a>
              <a
                href="https://srivastavasparsh.github.io/"
                target="_blank"
                rel="noopener noreferrer"
                className="transition hover:text-stone-900"
              >
                Portfolio
              </a>
            </div>
          </div>
        </footer>
      </main>

      {/* Clean Footer */}
      <footer className="mt-12 border-t border-stone-200/80 bg-white/60">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-4 py-6 text-center text-xs text-stone-500 sm:flex-row sm:px-6 sm:text-left">
          <p>
            <span className="font-semibold text-stone-800">PriceScout India</span> • Live
            cross-store price checker (Beta)
          </p>
          <p>
            Found a bug or missing store? Reply to the story or DM feedback—it directly helps
            improve matching.
          </p>
        </div>
      </footer>
    </div>
  );
}