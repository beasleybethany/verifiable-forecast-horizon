"""Read-only forecast CSV reconciliation; standard library only."""
import argparse
import csv
import json
from collections import Counter
from datetime import datetime, timedelta, timezone

ASSETS = ("BTC", "ETH", "SOL", "XRP", "DOGE")
MARKS = (3, 6, 9, 11, 12)
STEP = timedelta(minutes=15)

def timestamp(value):
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        raise ValueError("timezone required")
    return dt.astimezone(timezone.utc)

def reconcile(rows, start, end, as_of):
    if start > end or start.minute % 15 or end.minute % 15 or any(t.second or t.microsecond for t in (start,end)):
        raise ValueError("start/end must be ordered quarter-hour window ends")
    valid = {}
    duplicates, outside, after_cutoff, unknown_capture = [], [], [], []
    unknown_keys = set()
    legacy_kind_inferred = 0
    for row in rows:
        t, asset, mark = timestamp(row["window_end"]), row["asset"], int(row["minute"])
        if not start <= t <= end or asset not in ASSETS or mark not in MARKS:
            outside.append([t.isoformat(), asset, mark])
            continue
        expected_kind = "paper" if mark == 11 else "prediction"
        actual_kind = row.get("kind")
        if actual_kind is not None and actual_kind != expected_kind:
            raise ValueError(f"unexpected kind for canonical slot: {asset} {mark} {actual_kind}")
        try:
            captured = timestamp(row.get("captured_at") or "")
        except (ValueError, TypeError):
            unknown_capture.append([t.isoformat(), asset, mark])
            unknown_keys.add((t,asset,mark))
            continue
        if captured >= as_of:
            after_cutoff.append([t.isoformat(), asset, mark])
            continue
        if actual_kind is None:
            legacy_kind_inferred += 1
        if row["missed"].lower() not in {"true","false"}:
            raise ValueError("invalid missed flag")
        key = (t,asset,mark)
        if key in valid:
            duplicates.append([t.isoformat(), asset, mark])
            continue
        valid[key] = row
    if duplicates:
        raise ValueError(f"duplicate canonical keys: {duplicates}")
    stats, absent, pending = {}, [], []
    for mark in MARKS:
        subset = [r for (t,a,m),r in valid.items() if m == mark]
        misses = [r for r in subset if r["missed"].lower()=="true"]
        stats[mark] = {
            "recorded":len(subset), "marked_missed":len(misses),
            "missed_pct_of_recorded": round(100*len(misses)/len(subset),2) if subset else None,
            "missed_with_reason":sum(bool(r.get("reason") or r.get("skip_reason")) for r in misses),
            "missed_root_cause_unverified":sum(not (r.get("reason") or r.get("skip_reason")) or "unverified" in str(r.get("reason", "")).lower() or "no specific reason" in str(r.get("reason", "")).lower() for r in misses),
            "missed_reason_column_present":bool(subset and ("reason" in subset[0] or "skip_reason" in subset[0])),
            "closed_window_missing":0, "capture_time_unknown":0,
        }
    t=start
    while t<=end:
        for mark in MARKS:
            for asset in ASSETS:
                if (t,asset,mark) in valid: continue
                if (t,asset,mark) in unknown_keys:
                    stats[mark]["capture_time_unknown"]+=1
                    continue
                v={"window_end":t.isoformat(),"asset":asset,"minute":mark}
                # Do not pretend an absent row is an explicit miss; exclude still-open windows.
                if t<=as_of:
                    absent.append(v); stats[mark]["closed_window_missing"]+=1
                else:
                    pending.append(v)
        t+=STEP
    return {"by_minute":stats,
            "prediction_marked_missed":sum(stats[m]["marked_missed"] for m in (3,6,9,12)),
            "paper_marked_missed":stats[11]["marked_missed"],
            "all_marked_missed":sum(s["marked_missed"] for s in stats.values()),
            "recorded":len(valid),"closed_window_missing":absent,"open_window_missing":pending,
            "outside_scope":outside, "after_cutoff":after_cutoff, "unknown_capture_time":unknown_capture, "legacy_kind_inferred":legacy_kind_inferred, "calls_by_asset":dict(Counter(r["asset"] for r in valid.values() if r.get("called") in {"UP","DOWN"})),
            "signals":dict(Counter(r.get("signal","") for r in valid.values()))}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("csv"); p.add_argument("--start",required=True); p.add_argument("--end",required=True); p.add_argument("--as-of",required=True)
    p.add_argument("--dashboard-prediction-missed", type=int); p.add_argument("--dashboard-paper-missed",type=int)
    a=p.parse_args()
    with open(a.csv,encoding="utf-8-sig",newline="") as f:
        out=reconcile(list(csv.DictReader(f)),timestamp(a.start),timestamp(a.end),timestamp(a.as_of))
    out["dashboard_reconciliation"]={key: (None if observed is None else observed==out[key]) for key,observed in (("prediction_marked_missed",a.dashboard_prediction_missed),("paper_marked_missed",a.dashboard_paper_missed))}
    print(json.dumps(out,indent=2))
    if False in out["dashboard_reconciliation"].values(): raise SystemExit(1)
if __name__=="__main__": main()
