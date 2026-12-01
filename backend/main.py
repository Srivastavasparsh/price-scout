from collections import defaultdict
import json
import sqlite3
import time
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from matcher import (
    extract_query_from_input,
    fetch_shopping_results,
    filter_exact_matches,
)

load_dotenv()

DB_PATH = Path(__file__).parent / "pricescout.db"
CACHE_TTL_SECONDS = 6 * 60 * 60
REFRESH_COOLDOWN_SECONDS = 5 * 60
RATE_WINDOW_SECONDS = 60 * 60
LIVE_SCAN_LIMIT_PER_HOUR = 12

ip_scan_timestamps: dict[str, list[float]] = defaultdict(list)

app = FastAPI(title="PriceScout API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class CompareRequest(BaseModel):
    query: str
    force_refresh: bool = False


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS search_cache (
                query_key TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                updated_at REAL NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS price_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                query_key TEXT NOT NULL,
                store TEXT NOT NULL,
                price REAL NOT NULL,
                recorded_at REAL NOT NULL
            )
            """
        )


def get_client_ip(req: Request) -> str:
    forwarded = req.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return req.client.host if req.client else "unknown"


def check_rate_limit(client_ip: str, now: float) -> None:
    recent = [t for t in ip_scan_timestamps[client_ip] if now - t < RATE_WINDOW_SECONDS]
    if len(recent) >= LIVE_SCAN_LIMIT_PER_HOUR:
        ip_scan_timestamps[client_ip] = recent
        raise HTTPException(
            status_code=429,
            detail="Hourly live scan limit reached. Try one of the cached demo products or check back shortly.",
        )
    recent.append(now)
    ip_scan_timestamps[client_ip] = recent


init_db()


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/api/compare")
def compare_prices(payload: CompareRequest, req: Request):
    clean_query = extract_query_from_input(payload.query)
    if len(clean_query) < 2:
        raise HTTPException(status_code=400, detail="Enter a valid product name or URL.")

    query_key = clean_query.lower().strip()
    now = time.time()

    with get_connection() as conn:
        row = conn.execute(
            "SELECT payload_json, updated_at FROM search_cache WHERE query_key = ?",
            (query_key,),
        ).fetchone()

    if row:
        age = now - row["updated_at"]
        use_cache = (not payload.force_refresh and age < CACHE_TTL_SECONDS) or (
            payload.force_refresh and age < REFRESH_COOLDOWN_SECONDS
        )
        if use_cache:
            cached_result = json.loads(row["payload_json"])
            cached_result["cached"] = True
            return cached_result

    check_rate_limit(get_client_ip(req), now)

    try:
        raw_candidates = fetch_shopping_results(clean_query)
        product_name, offers = filter_exact_matches(clean_query, raw_candidates)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Lookup failed: {exc}")

    lowest_price = offers[0]["price"] if offers else None
    highest_price = offers[-1]["price"] if offers else None
    max_savings = (highest_price - lowest_price) if (lowest_price and highest_price) else 0

    result = {
        "query": clean_query,
        "product_name": product_name,
        "total_scanned": len(raw_candidates),
        "matched_count": len(offers),
        "lowest_price": lowest_price,
        "highest_price": highest_price,
        "max_savings": max_savings,
        "best_store": offers[0]["store"] if offers else None,
        "offers": offers,
        "cached": False,
        "checked_at": now,
    }

    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO search_cache (query_key, payload_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(query_key) DO UPDATE SET
                payload_json = excluded.payload_json,
                updated_at = excluded.updated_at
            """,
            (query_key, json.dumps(result), now),
        )
        for offer in offers:
            conn.execute(
                "INSERT INTO price_history (query_key, store, price, recorded_at) VALUES (?, ?, ?, ?)",
                (query_key, offer["store"], offer["price"], now),
            )

    return result


@app.get("/api/history")
def get_price_history(query: str):
    query_key = extract_query_from_input(query).lower().strip()
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT store, price, recorded_at
            FROM price_history
            WHERE query_key = ?
            ORDER BY recorded_at ASC
            """,
            (query_key,),
        ).fetchall()

    return {
        "query": query_key,
        "points": [dict(row) for row in rows],
    }