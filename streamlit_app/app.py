from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from time import monotonic, time
from zoneinfo import ZoneInfo

import streamlit as st

from core import refresh_due, window_clock, is_current_15m_market
from core import ASSETS, assess_spot_snapshot, fresh_contiguous_lookback, no_signal_reasons, parse_utc, verified_yes_direction
from market_data import fetch_asset_evidence

CENTRAL = ZoneInfo("America/Chicago")
PAGES = ["Overview", "Research Desk", "Data Quality", "Model & Signals", "Live Readiness", "History", "Reliability", "Safeguards"]


def time_label(timestamp):
    if timestamp is None:
        return "Unavailable"
    try:
        return datetime.fromtimestamp(float(timestamp), tz=timezone.utc).astimezone(CENTRAL).strftime("%b %d, %I:%M:%S %p CT")
    except (TypeError, ValueError, OverflowError, OSError):
        return "Unavailable"


def seconds_left(evidence, now):
    market = evidence.get("market")
    close_at = parse_utc(market.get("close_time")) if isinstance(market, dict) else None
    return close_at - now if close_at is not None else None


def assess(evidence, now):
    quotes = evidence.get("quotes", [])
    spot = assess_spot_snapshot(quotes, now)
    bars = evidence.get("bars", [])
    candles_ok, candles_note = fresh_contiguous_lookback(bars, now)
    market = evidence.get("market")
    asset_id = evidence.get("asset_id", "")
    if market and not is_current_15m_market(market, ASSETS.get(asset_id, {}).get("series", ""), now):
        market = None
    mapping, mapping_note = verified_yes_direction(market, ASSETS.get(asset_id, {}).get("series", "")) if market else (None, "No current market record")
    try:
        strike = float(market.get("floor_strike")) if market and market.get("floor_strike") not in (None, "") else None
    except (TypeError, ValueError, OverflowError):
        strike = None
    remaining = seconds_left(evidence, now)
    market_verified = bool(market and mapping and strike is not None and strike > 0 and remaining is not None and remaining > 0)
    blockers = no_signal_reasons(
        market_verified=market_verified,
        spot_fresh=spot["eligible"],
        candles_fresh=candles_ok,
        model_validated=False,
        fee_verified=False,
        seconds_left=remaining,
        net_edge=None,
    )
    blockers.insert(0, "Kalshi REST orderbook quote age is not independently verified; displayed prices cannot qualify a signal")
    return {
        "spot": spot,
        "candles_ok": candles_ok,
        "candles_note": candles_note,
        "mapping": mapping,
        "mapping_note": mapping_note,
        "strike": strike,
        "remaining": remaining,
        "market_verified": market_verified,
        "blockers": blockers,
    }


def safe_fetch(asset_id):
    try:
        return fetch_asset_evidence(asset_id)
    except Exception as exc:
        return {
            "asset_id": asset_id,
            "asset": ASSETS[asset_id],
            "observed_at": time(),
            "quotes": [],
            "bars": [],
            "candle_error": "Provider request failed",
            "market": None,
            "market_error": f"Could not read public market data ({type(exc).__name__})",
        }


def market_summary_row(asset_id, evidence, now):
    check = assess(evidence, now)
    market = evidence.get("market")
    return {
        "Asset": asset_id,
        "Signal": "NO SIGNAL",
        "Spot feeds": f"{len(check['spot']['fresh_quotes'])}/3 fresh",
        "Spread": f"{check['spot']['spread_pct']:.3f}%" if check["spot"]["spread_pct"] is not None else "Unavailable",
        "Candles": "Pass" if check["candles_ok"] else "Fail",
        "Rules": "Template match" if check["mapping"] else "Unverified",
        "Contract": market.get("ticker", "Unavailable") if market else "Unavailable",
        "Time left": window_clock(check["remaining"])[0],
        "Timing only": window_clock(check["remaining"])[1],
        "Observed": time_label(evidence.get("observed_at")),
    }


def render_market(evidence, check):
    market = evidence.get("market")
    if not market:
        st.info("No unique, currently open 15-minute binary contract was found.")
        if evidence.get("market_error"):
            st.caption(evidence["market_error"])
        return
    clock, phase = window_clock(check["remaining"])
    if phase in {"Expired", "Unavailable"}:
        st.warning(f"{phase} · Refresh to check for a new contract. NO SIGNAL")
        return
    st.write(f"**{market.get('title') or market.get('ticker')}**")
    st.caption(f"Ticker: {market.get('ticker')} · YES mapping: {check['mapping'] or 'Unverified'} · {check['mapping_note']}")
    left, middle, right = st.columns(3)
    left.metric("Reference strike", f"USD {check['strike']:,.6f}" if check["strike"] else "Unverified")
    middle.metric("Time left", clock)
    st.caption(f"{phase} · Timing only. All signal checks still apply.")
    right.metric("Closes", time_label(parse_utc(market.get("close_time"))))
    st.caption("Kalshi prices below are public REST snapshots. Their quote age is not verified for signal use.")
    st.write(
        f"YES bid / ask: {market.get('yes_bid_dollars', '—')} / {market.get('yes_ask_dollars', '—')} · "
        f"NO bid / ask: {market.get('no_bid_dollars', '—')} / {market.get('no_ask_dollars', '—')}"
    )


def render_feed_table(evidence, check, now):
    fresh_by_source = {quote["source"]: quote for quote in check["spot"]["fresh_quotes"]}
    rows = []
    for quote in evidence.get("quotes", []):
        source = quote.get("source", "unknown")
        live = fresh_by_source.get(source)
        event_at = quote.get("event_at")
        age = now - float(event_at) if event_at is not None else None
        latency = quote.get("latency")
        rows.append({
            "Source": source,
            "Price": f"USD {float(quote['price']):,.6f}" if quote.get("price") is not None else "Unavailable",
            "Exchange event": time_label(event_at),
            "Age now": f"{age:.2f}s" if age is not None else "Unknown",
            "Request time": f"{float(latency):.2f}s" if latency is not None else "—",
            "Fresh now": "Yes" if live else "No",
            "Note": quote.get("error") or "",
        })
    if rows:
        st.dataframe(rows, width="stretch", hide_index=True)
    else:
        st.info("No spot feed observations are stored for this snapshot.")


def render_gate_summary(evidence, check):
    st.error("NO SIGNAL · Forecasts remain locked because required model, fee, quote, and settlement checks are not connected.")
    for reason in check["blockers"]:
        st.write(f"• {reason}")
    if evidence.get("candle_error"):
        st.caption(evidence["candle_error"])
    if evidence.get("market_error"):
        st.caption(evidence["market_error"])


st.set_page_config(page_title="Horizon Observatory", page_icon="◉", layout="wide")
st.markdown(
    """
    <style>
    .stApp { background: #07111f; color: #e8f0fa; }
    [data-testid="stMetric"] { background: #0d1c2e; border: 1px solid #18344c; padding: 14px; border-radius: 12px; }
    div[data-testid="stAlert"] { border-radius: 12px; }
    section[data-testid="stSidebar"] { background: #0a1727; }
    </style>
    """,
    unsafe_allow_html=True,
)
st.title("Horizon Observatory")
st.caption("15-minute crypto research · Public data snapshots · Order execution disabled")

st.sidebar.markdown("### Workspace")
page = st.sidebar.radio("Workspace", PAGES, label_visibility="collapsed")
scope = st.sidebar.selectbox("Refresh scope", ["All five", *ASSETS.keys()])
asset_ids = list(ASSETS) if scope == "All five" else [scope]
st.sidebar.markdown("**Mode: Research only**")
active = page in {"Overview", "Research Desk", "Data Quality"}
auto = st.sidebar.toggle("Auto-refresh every 30 seconds", value=False)
st.sidebar.caption("Updates the selected scope on Overview, Research Desk and Data Quality while open. Quotes can go stale between updates.")
manual = st.sidebar.button("Refresh public data", type="primary")
st.sidebar.caption("GOLD, SILVER, and OIL remain disabled pending verified rules and feeds.")


def refresh_snapshots():
    st.session_state["last_attempt"] = monotonic()
    with st.spinner("Reading public market evidence…"):
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = {asset_id: pool.submit(safe_fetch, asset_id) for asset_id in asset_ids}
            refreshed = {asset_id: futures[asset_id].result() for asset_id in asset_ids}
    stored = st.session_state.setdefault("evidence_by_asset", {})
    stored.update(refreshed)
    st.session_state["evidence_by_asset"] = stored
    log = st.session_state.setdefault("refresh_log", [])
    log.append({
        "time": time(),
        "assets": ", ".join(asset_ids),
    })
    st.session_state["refresh_log"] = log[-20:]


if manual:
    refresh_snapshots()


@st.fragment(run_every=1 if active else None)
def render_page():
    if refresh_due(active and auto, st.session_state.get("last_attempt"), monotonic()):
        refresh_snapshots()
    evidence_by_asset = st.session_state.get("evidence_by_asset", {})
    available_assets = [asset_id for asset_id in ASSETS if asset_id in evidence_by_asset]
    now = time()

    if page == "Overview":
        st.subheader("Research overview")
        st.write("Only evidence captured in this browser session appears here. A missing or stale check keeps the result at NO SIGNAL.")
        if not available_assets:
            st.info("No market snapshot yet. Choose one asset or all five in the sidebar, then select **Refresh public data**.")
        else:
            summaries = [market_summary_row(asset_id, evidence_by_asset[asset_id], now) for asset_id in available_assets]
            checks = {asset_id: assess(evidence_by_asset[asset_id], now) for asset_id in available_assets}
            col1, col2, col3 = st.columns(3)
            col1.metric("Assets with snapshots", f"{len(available_assets)} / 5")
            col2.metric("Validated models", "0 connected")
            col3.metric("Research signals", "NO SIGNAL")
            st.dataframe(summaries, width="stretch", hide_index=True)
            stale_count = sum(not checks[asset_id]["spot"]["eligible"] or not checks[asset_id]["candles_ok"] for asset_id in available_assets)
            if stale_count:
                st.warning(f"{stale_count} asset snapshot(s) have at least one stale, missing, or disagreeing feed check.")
            st.caption("A passing feed or contract check alone never creates a forecast or trading signal.")

    elif page == "Research Desk":
        st.subheader("Research desk")
        asset_id = st.selectbox("Asset", list(ASSETS), index=list(ASSETS).index(scope) if scope in ASSETS else 0)
        evidence = evidence_by_asset.get(asset_id)
        if not evidence:
            st.info(f"No {asset_id} snapshot yet. Select **{asset_id}** in the sidebar and refresh.")
        else:
            check = assess(evidence, now)
            captured_at = evidence.get("observed_at")
            age = max(0, now - captured_at) if captured_at is not None else None
            st.caption(f"Snapshot: {time_label(captured_at)} · Snapshot age: {age:.1f}s" if age is not None else "Snapshot time unavailable")
            render_gate_summary(evidence, check)
            render_market(evidence, check)
            st.subheader("Spot observations")
            render_feed_table(evidence, check, now)

    elif page == "Data Quality":
        st.subheader("Data quality")
        st.write("Freshness is recalculated when this page reruns. Feed event time and request time are checked separately.")
        if not available_assets:
            st.info("Refresh public data to inspect feed and candle quality.")
        else:
            for asset_id in available_assets:
                evidence = evidence_by_asset[asset_id]
                check = assess(evidence, now)
                with st.expander(f"{asset_id} · {'spot and candle checks pass' if check['spot']['eligible'] and check['candles_ok'] else 'review required'}", expanded=(len(available_assets) == 1)):
                    st.write(f"**Spot:** {len(check['spot']['fresh_quotes'])}/3 currently fresh · cross-feed spread: {check['spot']['spread_pct']:.3f}%" if check["spot"]["spread_pct"] is not None else f"**Spot:** {len(check['spot']['fresh_quotes'])}/3 currently fresh · spread unavailable")
                    st.write(f"**Candles:** {check['candles_note']}")
                    st.write(f"**Rule template:** {check['mapping'] or 'unverified'} · {check['mapping_note']}")
                    st.caption("Rule-template matching is not a stored approved-rules hash check. Kalshi public REST quote freshness is not verified.")
                    if evidence.get("candle_error"):
                        st.caption(evidence["candle_error"])
                    render_feed_table(evidence, check, now)

    elif page == "Model & Signals":
        st.subheader("Model and signal gates")
        st.error("Signal calculation is disabled.")
        st.write("The Python page does not have the repository's walk-forward validated model, verified Kalshi fees, or an official settlement grader connected.")
        gates = [
            ("Supported asset", "BTC, ETH, SOL, XRP, DOGE only"),
            ("Action window", "3:00–5:30 remaining"),
            ("Minimum net edge", "6.5 percentage points after costs"),
            ("Spot event freshness", "Critical feeds no older than 4 seconds"),
            ("Closed candle age", "Under 120 seconds, with a contiguous 61-bar lookback"),
            ("Contract rules", "Known template match; approved rules-hash registry not connected"),
            ("Validated model", "Not connected"),
            ("Fee verification", "Not connected"),
            ("Settled-outcome grading", "Not connected"),
            ("Signal status", "NO SIGNAL"),
        ]
        st.dataframe([{"Gate": name, "Current requirement/status": value} for name, value in gates], width="stretch", hide_index=True)
        st.caption("These are the project's configured research gates, not evidence that the missing model or settlement checks have passed.")

    elif page == "Live Readiness":
        st.subheader("Live trading readiness")
        st.error("LIVE EXECUTION: DISABLED BY PROJECT POLICY")
        st.write("This research app cannot submit or cancel orders. These gates document the evidence required before any live-trading designation; they do not enable execution.")
        readiness = [
            ("Venue adapter and contract mapping", "NOT VERIFIED"),
            ("Exact exchange semantics", "NOT VERIFIED"),
            ("Authentication and credential security", "NOT VERIFIED"),
            ("Reconnect and recovery behavior", "NOT VERIFIED"),
            ("Rate-limit handling", "NOT VERIFIED"),
            ("Full order-book reconstruction and sequence continuity", "NOT VERIFIED"),
            ("Settlement reconciliation", "NOT VERIFIED"),
            ("Independent risk controls", "NOT VERIFIED"),
            ("End-to-end paper-trading evidence", "NOT VERIFIED"),
            ("Independent out-of-sample model evidence", "NOT VERIFIED"),
        ]
        st.dataframe(
            [{"Readiness gate": name, "Status": status} for name, status in readiness],
            width="stretch",
            hide_index=True,
        )
        st.warning("RESEARCH EDGE: UNPROVEN")
        st.caption("Statuses are copied from LIVE_READINESS_GATES.md. They are documentation, not live telemetry or evidence of a completed review.")

    elif page == "History":
        st.subheader("Snapshot history")
        log = st.session_state.get("refresh_log", [])
        if not log:
            st.info("No refreshes have been recorded in this browser session.")
        else:
            rows = [{
                "Refresh time": time_label(item["time"]),
                "Assets requested": item["assets"],
            } for item in reversed(log)]
            st.dataframe(rows, width="stretch", hide_index=True)
        st.warning("This short refresh list is temporary browser-session state. It is not a prediction journal or permanent audit record.")
        st.write("No forecast outcomes are recorded here, so no accuracy or profit figures are shown.")

    elif page == "Reliability":
        st.subheader("Worker and service status")
        st.warning("No independent worker is connected to this Streamlit page.")
        st.write("Session updates stop when you close this page. Auto-refresh runs only on Overview, Research Desk and Data Quality.")
        st.write("The repository's existing managed worker, database health, checkpoint records, error logs, and settlement table are not wired into the Streamlit app.")
        if available_assets:
            st.write(f"Latest session refresh: {time_label(max(e['observed_at'] for e in evidence_by_asset.values() if e.get('observed_at')))}")
        else:
            st.write("Latest session refresh: none")

    elif page == "Safeguards":
        st.subheader("Safety and scope")
        st.success("Research-only page · no orders can be submitted from this app.")
        items = [
            ("Exchange credentials", "Not used"),
            ("Portfolio and balance reads", "Not used"),
            ("Order submission or cancellation", "Not implemented"),
            ("Live execution", "Disabled"),
            ("Paper-order simulation", "Not implemented"),
            ("Database writes", "Not used"),
            ("Market data", "Public GET snapshots only"),
            ("Missing or stale evidence", "Shown as unavailable; signal remains NO SIGNAL"),
            ("Commodities", "Disabled pending verified rules and reliable feeds"),
        ]
        st.dataframe([{"Control": name, "Status": status} for name, status in items], width="stretch", hide_index=True)
        st.caption("No Kalshi API key or private signing key is read by this app.")

    st.divider()
    st.caption("Streamlit migration is in progress. This is a functional, read-only research shell; the existing production app is unchanged.")


render_page()
