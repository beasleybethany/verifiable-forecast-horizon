"""Fail-closed, pure checks for the read-only Horizon research desk."""
from __future__ import annotations

from datetime import datetime, timezone
import math
import re
from statistics import median
from typing import Any, Iterable

CONTRACT_SECONDS = 15 * 60
QUOTE_MAX_AGE_SECONDS = 4.0
CANDLE_MAX_AGE_SECONDS = 120.0
MIN_LOOKBACK_BARS = 61
MIN_NET_EDGE = 0.065
ACTIONABLE_MIN_SECONDS = 180.0
ACTIONABLE_MAX_SECONDS = 330.0
MAX_FEED_DISAGREEMENT_PCT = 0.15

ASSETS: dict[str, dict[str, str]] = {
    "BTC": {"series": "KXBTC15M", "coinbase": "BTC-USD", "kraken": "XBTUSD", "bitstamp": "btcusd", "settlement": "CF Benchmarks BRTI"},
    "ETH": {"series": "KXETH15M", "coinbase": "ETH-USD", "kraken": "ETHUSD", "bitstamp": "ethusd", "settlement": "CF Benchmarks ETHUSD_RTI"},
    "SOL": {"series": "KXSOL15M", "coinbase": "SOL-USD", "kraken": "SOLUSD", "bitstamp": "solusd", "settlement": "CF Benchmarks SOLUSD_RTI"},
    "XRP": {"series": "KXXRP15M", "coinbase": "XRP-USD", "kraken": "XRPUSD", "bitstamp": "xrpusd", "settlement": "CF Benchmarks XRPUSD_RTI"},
    "DOGE": {"series": "KXDOGE15M", "coinbase": "DOGE-USD", "kraken": "XDGUSD", "bitstamp": "dogeusd", "settlement": "CF Benchmarks DOGEUSD_RTI"},
}


def _finite(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return number if math.isfinite(number) else None


def parse_utc(value: Any) -> float | None:
    """Parse an explicit ISO-8601 timestamp to UTC epoch seconds; reject naive times."""
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            return None
        return parsed.astimezone(timezone.utc).timestamp()
    except (ValueError, OverflowError, OSError):
        return None


def is_current_15m_market(market: Any, series: str, now: float) -> bool:
    """Require one open binary contract in the expected series and exact 15-minute window."""
    now_value = _finite(now)
    if not isinstance(market, dict) or now_value is None or not series:
        return False
    ticker = market.get("ticker")
    if not isinstance(ticker, str) or not ticker.startswith(series + "-") or len(ticker) <= len(series) + 1:
        return False
    if market.get("status") not in {"active", "open"} or market.get("market_type") != "binary":
        return False
    start = parse_utc(market.get("open_time"))
    end = parse_utc(market.get("close_time"))
    return start is not None and end is not None and end - start == CONTRACT_SECONDS and start <= now_value < end


def select_unique_current_market(markets: Any, series: str, now: float) -> dict[str, Any] | None:
    if not isinstance(markets, list):
        return None
    candidates = [item for item in markets if is_current_15m_market(item, series, now)]
    return candidates[0] if len(candidates) == 1 else None


def verified_yes_direction(market: Any, series: str) -> tuple[str | None, str]:
    """Match the repository's known rule templates; unknown wording fails closed."""
    if not isinstance(market, dict):
        return None, "Market record missing"
    ticker = market.get("ticker", "")
    if not isinstance(ticker, str) or not ticker.startswith(series + "-"):
        return None, "Ticker does not belong to the expected series"
    if market.get("market_type") != "binary":
        return None, "Market is not binary"
    rules = market.get("rules_primary")
    if not isinstance(rules, str):
        return None, "Official primary rules are missing"
    strike_type = market.get("strike_type")
    if strike_type == "greater_or_equal" and re.search(r"\bis at least\b", rules, re.I) and re.search(r"resolves to Yes", rules, re.I):
        return "UP", "YES means settlement at or above the reference"
    if strike_type == "less" and re.search(r"\bis (below|less than)\b", rules, re.I):
        return "DOWN", "YES means settlement below the reference"
    return None, "Official rules do not match a verified template"


def quote_is_fresh(event_at: Any, received_at: Any, observed_at: Any, max_age: Any = QUOTE_MAX_AGE_SECONDS) -> bool:
    event, received, observed, limit = map(_finite, (event_at, received_at, observed_at, max_age))
    if None in (event, received, observed, limit) or limit < 0:
        return False
    if event > received or received > observed:
        return False
    return received - event <= limit and observed - event <= limit


def assess_spot_snapshot(quotes: Iterable[dict[str, Any]], observed_at: Any) -> dict[str, Any]:
    """Recheck event timestamps at render time; a cached fresh quote becomes stale."""
    now = _finite(observed_at)
    if now is None:
        return {"fresh_quotes": [], "composite": None, "spread_pct": None, "critical_fresh": False, "agreed": False, "eligible": False}
    fresh: list[dict[str, Any]] = []
    for quote in quotes:
        if not isinstance(quote, dict):
            continue
        price = _finite(quote.get("price"))
        latency = _finite(quote.get("latency"))
        event_at = _finite(quote.get("event_at"))
        received_at = _finite(quote.get("received_at"))
        source = quote.get("source")
        if (
            isinstance(source, str)
            and price is not None and price > 0
            and latency is not None and 0 <= latency <= QUOTE_MAX_AGE_SECONDS
            and event_at is not None and received_at is not None
            and quote_is_fresh(event_at, received_at, now)
        ):
            fresh.append({**quote, "price": price, "latency": latency, "event_at": event_at, "received_at": received_at, "fresh": True})
    prices = [quote["price"] for quote in fresh]
    composite = median(prices) if prices else None
    spread = ((max(prices) - min(prices)) / composite * 100) if composite and len(prices) >= 2 else None
    sources = {quote["source"] for quote in fresh}
    critical_fresh = {"coinbase", "kraken"} <= sources
    agreed = spread is not None and 0 <= spread < MAX_FEED_DISAGREEMENT_PCT
    return {
        "fresh_quotes": fresh,
        "composite": composite,
        "spread_pct": spread,
        "critical_fresh": critical_fresh,
        "agreed": agreed,
        "eligible": critical_fresh and agreed,
    }


def valid_candle(row: Any) -> bool:
    if not isinstance(row, dict):
        return False
    values = [_finite(row.get(key)) for key in ("open", "high", "low", "close", "volume")]
    if any(value is None for value in values):
        return False
    o, high, low, close, volume = values
    return min(o, high, low, close) > 0 and volume >= 0 and low <= min(o, close) <= max(o, close) <= high


def fresh_contiguous_lookback(bars: Iterable[dict[str, Any]], now: Any) -> tuple[bool, str]:
    """Require 61 real closed one-minute candles, no gaps, and a close under 120s old."""
    now_value = _finite(now)
    if now_value is None:
        return False, "Observation time is invalid"
    timed: list[tuple[float, dict[str, Any]]] = []
    for bar in bars:
        if not valid_candle(bar):
            continue
        stamp = _finite(bar.get("t"))
        if stamp is not None and stamp > 0:
            timed.append((stamp, bar))
    ordered = sorted(timed, key=lambda item: item[0])
    if len(ordered) < MIN_LOOKBACK_BARS:
        return False, f"Need {MIN_LOOKBACK_BARS} valid closed one-minute candles; found {len(ordered)}"
    recent = ordered[-MIN_LOOKBACK_BARS:]
    stamps = [int(item[0]) for item in recent]
    if any(stamp % 60_000 for stamp in stamps):
        return False, "Candle timestamps are not aligned to minute boundaries"
    if any(stamps[i] - stamps[i - 1] != 60_000 for i in range(1, len(stamps))):
        return False, "Recent candle window has a missing or duplicate minute"
    latest_close = stamps[-1] / 1000 + 60
    age = now_value - latest_close
    if age < 0 or age >= CANDLE_MAX_AGE_SECONDS:
        return False, f"Latest closed candle is {age:.1f}s old or has an invalid future timestamp"
    return True, f"{len(recent)} contiguous closed candles; latest close {age:.1f}s old"


def no_signal_reasons(
    *,
    market_verified: bool,
    spot_fresh: bool,
    candles_fresh: bool,
    model_validated: bool,
    fee_verified: bool,
    seconds_left: Any,
    net_edge: Any,
) -> list[str]:
    """Return blockers for research eligibility; this app has no order path."""
    reasons: list[str] = []
    if not market_verified:
        reasons.append("Contract timing, identity, or official YES mapping is unverified")
    if not spot_fresh:
        reasons.append("Required spot evidence is stale, incomplete, or disagreeing")
    if not candles_fresh:
        reasons.append("Closed one-minute candle lookback is stale or incomplete")
    if not model_validated:
        reasons.append("No walk-forward validated model is connected")
    if not fee_verified:
        reasons.append("Kalshi fee schedule is unverified")
    remaining = _finite(seconds_left)
    if remaining is None or not ACTIONABLE_MIN_SECONDS <= remaining <= ACTIONABLE_MAX_SECONDS:
        reasons.append("Outside the configured 3:00–5:30 remaining-time window")
    edge = _finite(net_edge)
    if edge is None:
        reasons.append("Net edge cannot be verified")
    elif edge < MIN_NET_EDGE:
        reasons.append("Net edge is below the 6.5 percentage-point minimum")
    reasons.append("Forecast calculation and settled-outcome validation are not connected")
    return reasons


def window_clock(seconds_left: Any) -> tuple[str, str]:
    """Describe timing only. The rounded clock never determines eligibility."""
    seconds = _finite(seconds_left)
    if isinstance(seconds_left, bool) or seconds is None or seconds > CONTRACT_SECONDS:
        return "—", "Unavailable"
    if seconds <= 0:
        return "00:00", "Expired"
    minutes, seconds_part = divmod(math.ceil(seconds), 60)
    phase = "Research window"
    if seconds > ACTIONABLE_MAX_SECONDS:
        phase = "Waiting"
    elif seconds < ACTIONABLE_MIN_SECONDS:
        phase = "Window passed"
    return f"{minutes:02d}:{seconds_part:02d}", phase


def refresh_due(enabled: bool, last_attempt: float | None, now: float) -> bool:
    """Use monotonic session time. Failed attempts also consume the interval."""
    return enabled and (last_attempt is None or now - last_attempt >= 30)
