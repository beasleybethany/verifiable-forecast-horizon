#!/usr/bin/env python3
"""Research-only scoring of the frozen SELECT export, never a live connection."""
from __future__ import annotations
import collections
import datetime as dt
import hashlib
import json
import math
import pathlib
import random
import re
import sys

UTC = dt.timezone.utc
START = dt.datetime(2027, 1, 2, 10, tzinfo=UTC)
CUTOFF = dt.datetime(2027, 2, 2, 10, tzinfo=UTC)
SLOTS = int((CUTOFF-START).total_seconds()/900)
MARKS = (3, 6, 9, 12)
EARLY = MARKS[:-1]
PRIMARY = frozenset(("KXBTC15M", "KXETH15M", "KXSOL15M", "KXXRP15M"))
LEGACY_DOGE = "KXDOGE15M"
CATALOG = {
    "KXBTC15M":"BTC", "KXETH15M":"ETH", "KXSOL15M":"SOL", "KXXRP15M":"XRP", "KXDOGE15M":"DOGE",
    "KXBNB15M":"BNB", "KXHYPE15M":"HYPE", "KXNEAR15M":"NEAR", "KXZEC15M":"ZEC",
    "KXADA15M":"ADA", "KXBCH15M":"BCH", "KXTON15M":"TON", "KXGOLD15M":"GOLD", "KXSILVER15M":"SILVER",
    "KXWTI15M":"OIL", "KXBRENT15M":"BRENT", "KXNATGAS15M":"NATURAL GAS", "KXCOPPER15M":"COPPER",
    "KXPLATINUM15M":"PLATINUM", "KXPALLADIUM15M":"PALLADIUM", "KXCOFFEE15M":"COFFEE",
}
UNAVAILABLE = {"KXADA15M", "KXBCH15M", "KXTON15M", "KXCOFFEE15M"}
DRAWS = 5000
BASE_SEED = 20270102
DAY_MIN = 30
WINDOW_MIN = 200
CONFIDENCE = 1 - .05/3  # Three fixed mark comparisons, within each asset only.
EPS = 1e-6


def require(condition: bool, message: str):
    if not condition:
        raise ValueError(message)


def timestamp(value):
    require(isinstance(value, str), "timestamp missing or non-text")
    result = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    require(result.tzinfo is not None, "timestamp must include a UTC offset")
    return result.astimezone(UTC)


def count(value):
    require(type(value) is int and value >= 0, "invalid count")
    return value


def boolean(value):
    require(type(value) is bool, "invalid boolean")
    return value


def number(value):
    require(type(value) in (str, int, float), "missing or invalid finite number")
    result = float(value)
    require(math.isfinite(result), "non-finite number")
    return result


def probability(value):
    p = number(value)
    require(0 <= p <= 1, "probability out of range")
    return p


def json_payload(raw):
    payload = raw if isinstance(raw, dict) else json.loads(raw)
    require(isinstance(payload, dict), "invalid payload")
    return payload


def parse_window(row):
    series, start = row["series"], timestamp(row["window_start"])
    end = start + dt.timedelta(minutes=15)
    require(START <= start < CUTOFF, "window outside frozen interval")
    p = json_payload(row["payload"])
    on_grid = start.microsecond == 0 and int(start.timestamp()) % 900 == 0
    require(boolean(p["on_grid"]) == on_grid, "calendar grid flag mismatch")
    ambiguous, mixed, explicit = (boolean(p[k]) for k in ("ambiguous", "mixed_tickers", "explicit_target_lineage"))
    receipts = p["marks"]
    require(isinstance(receipts,list) and [r["minute"] for r in receipts] == list(MARKS), "missing/mixed canonical mark array")
    checked = {}
    raw_rows = captured_rows = missed_rows = explicit_rows = 0
    duplicate = False
    for r in receipts:
        mark = r["minute"]
        raw, captured, missed, target_lineage = (count(r[k]) for k in (
            "recorded_rows","captured_by_cutoff_rows","missed_by_cutoff_rows","explicit_target_lineage_rows"))
        require(missed<=captured<=raw and target_lineage<=captured, "inconsistent mark counts")
        raw_rows += raw; captured_rows += captured; missed_rows += missed; explicit_rows += target_lineage
        duplicate |= captured>1
        eligible = boolean(r["eligible"])
        entry = {"raw":raw,"captured":captured,"missed":missed,"eligible":eligible}
        if eligible:
            require(on_grid and not (ambiguous or mixed or explicit) and captured==1 and missed==0,
                    "invalid/mixed/ambiguous/explicit-target receipt marked eligible")
            require(end<=CUTOFF and count(r["fresh_venues"]) in (2,3), "unverified fresh quorum/window")
            at = timestamp(r["captured_at"])
            scheduled = start + dt.timedelta(minutes=mark)
            require(scheduled<=at<=scheduled+dt.timedelta(seconds=5) and at<end, "late/future mark marked eligible")
            ticker, rules = r["ticker"], r["rules_sha256"]
            require(isinstance(ticker,str) and ticker.startswith(series+"-") and len(ticker)>len(series)+1,
                    "eligible ticker identity mismatch")
            require(isinstance(rules,str) and re.fullmatch(r"[0-9a-fA-F]{64}", rules) is not None, "eligible rules fingerprint invalid")
            ref = number(r["reference"])
            require(ref>0 and target_lineage==0, "invalid reference/explicit lineage")
            y = r["y"]
            if y is not None:
                require(type(y) is int and y in (0,1), "invalid official label")
                for key in ("settled_at","kalshi_fetched_at","oracle_received_at"):
                    require(end<=timestamp(r[key])<=CUTOFF, "official label timing outside cutoff")
            else:
                require(all(r[k] is None for k in ("settled_at","kalshi_fetched_at","oracle_received_at")), "unverified label has receipt times")
            entry.update(p=probability(r["p"]),y=y,ticker=ticker,reference=ref,rules=rules,model_version=r["model_version"])
        else:
            require(all(r[k] is None for k in ("p","y","ticker","reference","rules_sha256","fresh_venues","captured_at","model_version","settled_at","kalshi_fetched_at","oracle_received_at")), "noneligible mark contains scoring fields")
        checked[mark] = entry
    require(raw_rows==count(p["recorded_rows"])>0, "window row total wrong")
    require(boolean(p["captured_by_cutoff"]) == (captured_rows>0), "cutoff coverage flag mismatch")
    require(ambiguous==duplicate and explicit==(explicit_rows>0), "window integrity flags mismatch")
    available = [m for m in MARKS if checked[m]["eligible"]]
    first = available[0] if available else None
    require(first==p["first_minute"], "first eligible was not selected before labels")
    pair = bool(first in EARLY and checked[12]["eligible"] and all(
        checked[first][k]==checked[12][k] for k in ("ticker","reference","rules")))
    require(boolean(p["prelabel_pair"])==pair, "pair identity/eligibility mismatch")
    y = None
    if pair:
        a,b = checked[first],checked[12]
        # Different verified labels for one identical contract are an integrity violation.
        require(a["y"] is None or b["y"] is None or a["y"]==b["y"], "conflicting official pair labels")
        if a["y"] is not None and a["y"]==b["y"]:
            y=a["y"]
    require(p["pair_y"]==y and (y is None or type(p["pair_y"]) is int), "pair label differs from verified mark labels")
    return {"series":series,"window_start":start,"on_grid":on_grid,"captured_by_cutoff":captured_rows>0,
            "ambiguous":ambiguous or mixed,"explicit":explicit,"marks":checked,"first":first,"pair":pair,"y":y}


def score_points(points):
    n=len(points)
    if not n: return {"n":0,"brier":None,"logloss":None,"ece_10_bins":None,
                      "high_confidence_n":0,"high_confidence_wrong":0}
    bins=collections.defaultdict(list)
    for p,y in points: bins[min(int(p*10),9)].append((p,y))
    ece=sum(abs(sum(p-y for p,y in group)) for group in bins.values())/n
    return {"n":n,"brier":sum((p-y)**2 for p,y in points)/n,
            "logloss":sum(-math.log(max(EPS,min(1-EPS,p if y else 1-p))) for p,y in points)/n,
            "ece_10_bins":ece,"high_confidence_n":sum(p<=.3 or p>=.7 for p,y in points),
            "high_confidence_wrong":sum((p<=.3 and y==1) or (p>=.7 and y==0) for p,y in points)}


def quantile(sorted_values, q):
    pos=(len(sorted_values)-1)*q
    low=math.floor(pos); high=math.ceil(pos)
    return sorted_values[low]+(sorted_values[high]-sorted_values[low])*(pos-low)


def paired_bootstrap(pairs, series, first_mark):
    """Sample day clusters, retain all paired windows within each drawn day."""
    by_day=collections.defaultdict(list)
    for day,early,late,y in pairs:
        by_day[day].append((early-y)**2-(late-y)**2)
    day_totals=[(len(values),math.fsum(values)) for day,values in sorted(by_day.items())]
    n=sum(c for c,_ in day_totals)
    delta=math.fsum(v for _,v in day_totals)/n if n else None
    early_metrics=score_points([(a,y) for _,a,_,y in pairs]); late_metrics=score_points([(b,y) for _,_,b,y in pairs])
    report={"paired_windows":n,"day_blocks":len(day_totals),"early":early_metrics,"minute12":late_metrics,
            "brier_delta_early_minus_late":delta,"confidence_interval":None,"status":"insufficient_evidence"}
    if series not in PRIMARY or first_mark not in EARLY:
        report["status"]="legacy_DOGE_descriptive" if series==LEGACY_DOGE else "unregistered_or_pooled_descriptive"
        return report
    if n<WINDOW_MIN or len(day_totals)<DAY_MIN: return report
    # Separate stable per-stratum RNG, independent of input order and Python hash randomization.
    seed=int.from_bytes(hashlib.sha256(f"{BASE_SEED}:{series}:{first_mark}".encode()).digest()[:8],"big")
    rng=random.Random(seed)
    samples=[]
    for _ in range(DRAWS):
        chosen=[day_totals[rng.randrange(len(day_totals))] for _ in range(len(day_totals))]
        samples.append(math.fsum(v for _,v in chosen)/sum(c for c,_ in chosen))
    samples.sort(); alpha=(1-CONFIDENCE)/2
    low,high=quantile(samples,alpha),quantile(samples,1-alpha)
    report.update(status="interval_estimated",confidence_interval=[low,high],draws=DRAWS,seed=seed,
                  confidence_level=CONFIDENCE,descriptive_interval_direction="early_higher_error" if low>0 else "early_lower_error" if high<0 else "inconclusive")
    return report


def evaluate(rows):
    require(isinstance(rows,list), "input must be complete export JSON array")
    summaries={}; windows=collections.defaultdict(list); keys=set(); tickers={}
    for row in rows:
        require(isinstance(row,dict) and row.get("series") in CATALOG,"unregistered catalog row")
        series=row["series"]
        if row["record_type"]=="series_summary":
            require(series not in summaries and row.get("window_start") is None,"duplicate/invalid summary")
            s=json_payload(row["payload"])
            require(s["asset"]==CATALOG[series] and s["catalog_as_of"]=="2026-12-31", "catalog identity mismatch")
            require(s["last_verified_catalog_status"]==("unavailable" if series in UNAVAILABLE else "listed"), "catalog status mismatch")
            require(timestamp(s["study_start"])==START and timestamp(s["study_cutoff"])==CUTOFF, "cutoff not preregistered")
            require(count(s["calendar_slots"])==SLOTS, "unexpected nominal calendar slots")
            summaries[series]=s
        else:
            require(row["record_type"]=="observed_window", "invalid record type")
            w=parse_window(row); key=(series,w["window_start"])
            require(key not in keys,"duplicate series/window export rows")
            keys.add(key)
            for m in w["marks"].values():
                if m["eligible"]:
                    ticker=m["ticker"]
                    require(ticker not in tickers or tickers[ticker]==key,"eligible ticker maps to multiple windows")
                    tickers[ticker]=key
            windows[series].append(w)
    require(set(summaries)==set(CATALOG),"missing one or more catalog summaries")
    result={"research_only":True,"model_promotion_allowed":False,"market_midpoint":"NOT_AVAILABLE",
            "expected_value":"NOT_AVAILABLE","study_start":START.isoformat(),"study_cutoff":CUTOFF.isoformat(),
            "supports_confirmatory_model_validation":False,"ci_family":"three first-mark comparisons within each registered asset only",
            "limitations":"Paired timing study only. Receipt timestamps are not immutable database commit attestations. Missing slots are not necessarily open contracts. Verify actual source/deployment lineage before interpretation.","series":{}}
    for series,s in sorted(summaries.items()):
        ws=sorted(windows[series],key=lambda w:w["window_start"])
        recorded=len(ws); captured_grid=sum(w["on_grid"] and w["captured_by_cutoff"] for w in ws)
        require(recorded==count(s["recorded_windows_export"]),f"{series}: incomplete window export")
        require(captured_grid==count(s["captured_grid_windows"]) and SLOTS-captured_grid==count(s["absent_model_calendar_slots"]),f"{series}: coverage mismatch")
        require(sum(not w["on_grid"] for w in ws)==count(s["off_grid_windows"]) and sum(w["ambiguous"] for w in ws)==count(s["ambiguous_windows"]),f"{series}: integrity count mismatch")
        fave_rows=count(s["favorite_rows_by_cutoff"]); fave_grid=count(s["favorite_grid_windows"])
        require(fave_grid<=min(SLOTS,fave_rows) and count(s["favorite_fresh_recorded_settlements"])<=fave_rows,"favorite coverage mismatch")
        item={"coverage":s,"cohort":"registered_legacy_baseline" if series in PRIMARY else "legacy_DOGE_exploratory" if series==LEGACY_DOGE else "not_registered_for_inference",
              "first_eligible":{str(mark):sum(w["first"]==mark for w in ws) for mark in MARKS},
              "no_eligible_recorded_windows":sum(w["first"] is None for w in ws),
              "explicit_target_lineage_windows_excluded":sum(w["explicit"] for w in ws),
              "per_mark":{},"timing_strata":{}}
        for mark in MARKS:
            ms=[w["marks"][mark] for w in ws]; points=[(m["p"],m["y"]) for m in ms if m["eligible"] and m["y"] is not None]
            item["per_mark"][str(mark)]={"recorded_at_export_windows":sum(m["raw"]>0 for m in ms),
              "captured_by_cutoff_grid_windows":sum(w["on_grid"] and w["marks"][mark]["captured"]>0 for w in ws),
              "absent_calendar_slots":SLOTS-sum(w["on_grid"] and w["marks"][mark]["captured"]>0 for w in ws),
              "missed_rows":sum(m["missed"] for m in ms),"eligible_windows":sum(m["eligible"] for m in ms),
              "settlement_scoring":score_points(points)}
        all_pairs=[]
        for mark in EARLY:
            selected=[w for w in ws if w["first"]==mark and w["pair"]]
            pairs=[(w["window_start"].date(),w["marks"][mark]["p"],w["marks"][12]["p"],w["y"]) for w in selected if w["y"] is not None]
            all_pairs.extend(pairs)
            item["timing_strata"][str(mark)]={"prelabel_pairs":len(selected),"pairs_without_verified_cutoff_label":len(selected)-len(pairs),**paired_bootstrap(pairs,series,mark)}
        item["all_first_before_12_descriptive"]=paired_bootstrap(all_pairs,series,"all")
        result["series"][series]=item
    return result


def main(argv):
    require(len(argv)==2, "usage: python3 evaluate-prospective.py complete-export.json")
    require(dt.datetime.now(UTC)>=CUTOFF, "study cutoff has not arrived; no final inference allowed")
    raw=pathlib.Path(argv[1]).read_bytes()
    result=evaluate(json.loads(raw)); result["input_sha256"]=hashlib.sha256(raw).hexdigest()
    print(json.dumps(result,indent=2,sort_keys=True,allow_nan=False))


if __name__ == "__main__":
    try: main(sys.argv)
    except (ValueError,KeyError,TypeError,OSError) as exc:
        sys.exit(f"BLOCKED: {exc}")
