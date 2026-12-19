"""Read-only public exchange and Kalshi snapshots for the Streamlit desk."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from time import time
from urllib.parse import urlparse

import requests

from core import ASSETS, parse_utc, select_unique_current_market

KALSHI_API = "https://external-api.kalshi.com/trade-api/v2"
ALLOWED_HOSTS = {
    "external-api.kalshi.com",
    "api.elections.kalshi.com",
    "api.exchange.coinbase.com",
    "api.kraken.com",
    "www.bitstamp.net",
}
MAX_RESPONSE_BYTES = 2_000_000
TIMEOUT = (3, 8)


class SourceError(RuntimeError):
    pass


def get_json(source: str, url: str, params: dict | None = None):
    """GET only from fixed, allow-listed public providers; never attach credentials."""
    try:
        response = requests.get(
            url,
            params=params,
            headers={"Accept": "application/json", "User-Agent": "Horizon-Research-Desk/0.2"},
            timeout=TIMEOUT,
            allow_redirects=True,
        )
    except requests.RequestException as exc:
        raise SourceError(f"{source}: request failed ({type(exc).__name__})") from None
    for hop in [*response.history, response]:
        if urlparse(hop.url).hostname not in ALLOWED_HOSTS:
            raise SourceError(f"{source}: rejected redirect to an unapproved host")
    if response.status_code != 200:
        raise SourceError(f"{source}: provider returned HTTP {response.status_code}")
    if len(response.content) > MAX_RESPONSE_BYTES:
        raise SourceError(f"{source}: provider response exceeded the size limit")
    try:
        return response.json()
    except ValueError:
        raise SourceError(f"{source}: provider returned invalid JSON") from None


def _number(value):
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return number if number > 0 else None


def _quote(source: str, fetch):
    started = time()
    try:
        body = fetch()
        received = time()
        price = None
        event_at = None
        if source == "coinbase":
            if isinstance(body, dict):
                price = _number(body.get("price"))
                event_at = parse_utc(body.get("time"))
        elif source == "kraken":
            result = body.get("result", {}) if isinstance(body, dict) else {}
            pairs = [value for key, value in result.items() if key != "last" and isinstance(value, list)] if isinstance(result, dict) else []
            if len(pairs) == 1:
                parsed = []
                for row in pairs[0]:
                    if not isinstance(row, list) or len(row) < 3:
                        continue
                    candidate = _number(row[0])
                    try:
                        stamp = float(row[2])
                    except (TypeError, ValueError, OverflowError):
                        continue
                    if candidate is not None and stamp > 0:
                        parsed.append((stamp, candidate))
                if parsed:
                    event_at, price = max(parsed, key=lambda item: item[0])
        else:
            parsed = []
            if isinstance(body, list):
                for row in body:
                    if not isinstance(row, dict):
                        continue
                    candidate = _number(row.get("price"))
                    try:
                        stamp = float(row.get("date"))
                    except (TypeError, ValueError, OverflowError):
                        continue
                    if candidate is not None and stamp > 0:
                        parsed.append((stamp, candidate))
            if parsed:
                event_at, price = max(parsed, key=lambda item: item[0])
        if price is None or event_at is None:
            raise SourceError(f"{source}: price or exchange timestamp missing")
        return {
            "source": source,
            "price": price,
            "event_at": float(event_at),
            "received_at": received,
            "latency": received - started,
            "error": None,
        }
    except Exception as exc:
        message = str(exc) if isinstance(exc, SourceError) else "unexpected response shape"
        return {"source": source, "price": None, "event_at": None, "received_at": None, "latency": None, "error": message}


def fetch_spot_quotes(asset: dict):
    jobs = {
        "coinbase": lambda: get_json("coinbase", f"https://api.exchange.coinbase.com/products/{asset['coinbase']}/ticker"),
        "kraken": lambda: get_json("kraken", "https://api.kraken.com/0/public/Trades", {"pair": asset["kraken"], "count": "10"}),
        "bitstamp": lambda: get_json("bitstamp", f"https://www.bitstamp.net/api/v2/transactions/{asset['bitstamp']}/", {"time": "minute"}),
    }
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = {source: pool.submit(_quote, source, fetch) for source, fetch in jobs.items()}
        return [futures[source].result() for source in jobs]


def fetch_kraken_bars(asset: dict, requested_at: float):
    body = get_json(
        "kraken candles",
        "https://api.kraken.com/0/public/OHLC",
        {"pair": asset["kraken"], "interval": "1"},
    )
    if not isinstance(body, dict) or body.get("error"):
        raise SourceError("kraken candles: OHLC response unavailable")
    result = body.get("result", {})
    series = [value for key, value in result.items() if key != "last" and isinstance(value, list)] if isinstance(result, dict) else []
    if len(series) != 1:
        raise SourceError("kraken candles: pair was missing or ambiguous")
    rows = []
    requested_ms = requested_at * 1000
    for row in series[0]:
        if not isinstance(row, list) or len(row) < 7:
            continue
        try:
            stamp = int(float(row[0]) * 1000)
            candle = {
                "t": stamp,
                "open": float(row[1]),
                "high": float(row[2]),
                "low": float(row[3]),
                "close": float(row[4]),
                "volume": float(row[6]),
            }
        except (TypeError, ValueError, OverflowError):
            continue
        if stamp + 60_000 <= requested_ms:
            rows.append(candle)
    return rows


def fetch_current_market(asset: dict, now: float):
    body = get_json(
        "Kalshi",
        f"{KALSHI_API}/markets",
        {"series_ticker": asset["series"], "status": "open", "limit": "5"},
    )
    if not isinstance(body, dict):
        raise SourceError("Kalshi: market listing was invalid")
    return select_unique_current_market(body.get("markets"), asset["series"], now)


def fetch_asset_evidence(asset_id: str):
    """Collect one public snapshot. REST quote prices are observations, not signal-grade."""
    if asset_id not in ASSETS:
        raise ValueError(f"Unsupported asset: {asset_id}")
    asset = ASSETS[asset_id]
    started_at = time()
    with ThreadPoolExecutor(max_workers=3) as pool:
        spot_future = pool.submit(fetch_spot_quotes, asset)
        candle_future = pool.submit(fetch_kraken_bars, asset, started_at)
        market_future = pool.submit(fetch_current_market, asset, started_at)
        try:
            quotes = spot_future.result()
        except Exception as exc:
            quotes = [{"source": "spot feeds", "price": None, "event_at": None, "received_at": None, "latency": None, "error": str(exc) if isinstance(exc, SourceError) else "provider request failed"}]
        try:
            bars = candle_future.result()
            candle_error = None
        except Exception as exc:
            bars = []
            candle_error = str(exc) if isinstance(exc, SourceError) else "Candle provider response unavailable"
        try:
            market = market_future.result()
            market_error = None
        except Exception as exc:
            market = None
            market_error = str(exc) if isinstance(exc, SourceError) else "Kalshi response unavailable"
    return {
        "asset_id": asset_id,
        "asset": asset,
        "observed_at": time(),
        "quotes": quotes,
        "bars": bars,
        "candle_error": candle_error,
        "market": market,
        "market_error": market_error,
    }
