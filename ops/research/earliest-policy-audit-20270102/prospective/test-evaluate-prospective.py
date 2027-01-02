"""Synthetic unit and optional independent local SQL-export integration tests."""
import copy
import datetime as dt
import importlib.util
import json
import math
import os
import pathlib
import unittest

spec=importlib.util.spec_from_file_location('protocol', pathlib.Path(__file__).with_name('evaluate-prospective.py'))
m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)


def ts(t): return t.isoformat()


def synthetic_mark(series,w,minute,p=None,y=None,reference=100,ticker=None):
    eligible=p is not None
    return {"minute":minute,"recorded_rows":int(eligible),"captured_by_cutoff_rows":int(eligible),
        "missed_by_cutoff_rows":0,"explicit_target_lineage_rows":0,"eligible":eligible,
        "ticker":(ticker or f"{series}-{int(w.timestamp())}") if eligible else None,
        "reference":reference if eligible else None,"rules_sha256":"a"*64 if eligible else None,
        "captured_at":ts(w+dt.timedelta(minutes=minute,seconds=1)) if eligible else None,
        "fresh_venues":2 if eligible else None,"model_version":"baseline-gauss" if eligible else None,
        "p":p,"y":y,"settled_at":ts(w+dt.timedelta(minutes=15,seconds=1)) if y is not None else None,
        "kalshi_fetched_at":ts(w+dt.timedelta(minutes=15,seconds=2)) if y is not None else None,
        "oracle_received_at":ts(w+dt.timedelta(minutes=15,seconds=3)) if y is not None else None}


def synthetic_window(series,w,first=3,p_early=.6,p_late=.9,y=1,first_label=None):
    mark_receipts=[]
    for mark in m.MARKS:
        if mark==first: mark_receipts.append(synthetic_mark(series,w,mark,p_early,y if first_label is None else first_label))
        elif mark==12: mark_receipts.append(synthetic_mark(series,w,mark,p_late,y))
        else: mark_receipts.append(synthetic_mark(series,w,mark))
    pair=first in m.EARLY
    return {"record_type":"observed_window","series":series,"window_start":ts(w),"payload":{
        "on_grid":True,"ambiguous":False,"mixed_tickers":False,"explicit_target_lineage":False,
        "captured_by_cutoff":True,"recorded_rows":sum(r["recorded_rows"] for r in mark_receipts),
        "first_minute":first,"prelabel_pair":pair,"pair_y":y if pair else None,"marks":mark_receipts}}


def export(windows):
    summaries=[]
    for series,asset in m.CATALOG.items():
        ws=[w["payload"] for w in windows if w["series"]==series]
        captured=sum(w["on_grid"] and w["captured_by_cutoff"] for w in ws)
        summaries.append({"record_type":"series_summary","series":series,"window_start":None,"payload":{
            "asset":asset,"last_verified_catalog_status":"unavailable" if series in m.UNAVAILABLE else "listed",
            "catalog_as_of":"2026-12-31","study_start":ts(m.START),"study_cutoff":ts(m.CUTOFF),"calendar_slots":m.SLOTS,
            "recorded_windows_export":len(ws),"captured_grid_windows":captured,"absent_model_calendar_slots":m.SLOTS-captured,
            "off_grid_windows":sum(not w["on_grid"] for w in ws),"ambiguous_windows":sum(w["ambiguous"] or w["mixed_tickers"] for w in ws),
            "favorite_rows_by_cutoff":0,"favorite_grid_windows":0,"favorite_fresh_recorded_settlements":0}})
    return summaries+windows


def pairs(days=30,per_day=7):
    return [(m.START.date()+dt.timedelta(days=d),.6,.9,1) for d in range(days) for _ in range(per_day)]


class ProtocolTests(unittest.TestCase):
    def test_fixed_study_and_known_scores(self):
        self.assertEqual(m.SLOTS,2976)
        score=m.score_points([(.5,0),(.5,1)])
        self.assertAlmostEqual(score['brier'],.25); self.assertAlmostEqual(score['logloss'],math.log(2)); self.assertEqual(score['ece_10_bins'],0)

    def test_paired_bootstrap_known_constant_delta(self):
        r=m.paired_bootstrap(pairs(),'KXBTC15M',3)
        self.assertEqual(r['status'],'interval_estimated');self.assertEqual(r['paired_windows'],210);self.assertEqual(r['day_blocks'],30)
        self.assertEqual(r['draws'],5000);self.assertAlmostEqual(r['confidence_level'],.9833333333333333)
        self.assertAlmostEqual(r['brier_delta_early_minus_late'],.15)
        for bound in r['confidence_interval']:self.assertAlmostEqual(bound,.15)

    def test_bootstrap_determinism_and_day_blocks(self):
        varied=[(day,a,b,int(i%2==0)) for i,(day,a,b,_) in enumerate(pairs())]
        r=m.paired_bootstrap(varied,'KXBTC15M',3)
        self.assertEqual(r['confidence_interval'],m.paired_bootstrap(varied,'KXBTC15M',3)['confidence_interval'])
        self.assertEqual(r['confidence_interval'],m.paired_bootstrap(list(reversed(varied)),'KXBTC15M',3)['confidence_interval'])
        self.assertNotEqual(r['confidence_interval'][0],r['confidence_interval'][1])

    def test_insufficient_days_or_windows(self):
        twenty_nine=m.paired_bootstrap(pairs(days=29),'KXBTC15M',3)
        self.assertGreaterEqual(twenty_nine['paired_windows'],200);self.assertIsNone(twenty_nine['confidence_interval'])
        sparse=[(day,a,b,y) for day,a,b,y in pairs(per_day=6)]
        self.assertEqual(len(sparse),180);self.assertIsNone(m.paired_bootstrap(sparse,'KXBTC15M',3)['confidence_interval'])

    def test_doge_and_unregistered_and_pooled_descriptive_only(self):
        for series,mark in [('KXDOGE15M',3),('KXBNB15M',3),('KXBTC15M','all')]:
            r=m.paired_bootstrap(pairs(),series,mark);self.assertIsNone(r['confidence_interval'])
        self.assertEqual(m.paired_bootstrap(pairs(),'KXDOGE15M',3)['status'],'legacy_DOGE_descriptive')

    def test_pipeline_full_synthetic_cluster_coverage(self):
        rows=[synthetic_window('KXBTC15M',m.START+dt.timedelta(days=d,minutes=15*i)) for d in range(30) for i in range(7)]
        report=m.evaluate(export(rows))
        btc=report['series']['KXBTC15M']; self.assertEqual(btc['coverage']['captured_grid_windows'],210)
        self.assertEqual(btc['timing_strata']['3']['paired_windows'],210)
        self.assertEqual(btc['timing_strata']['3']['status'],'interval_estimated')
        self.assertIsNone(btc['all_first_before_12_descriptive']['confidence_interval'])
        self.assertEqual(btc['per_mark']['6']['absent_calendar_slots'],2976)
        self.assertEqual(report['series']['KXGOLD15M']['coverage']['absent_model_calendar_slots'],2976)
        self.assertFalse(report['model_promotion_allowed']);self.assertEqual(report['market_midpoint'],'NOT_AVAILABLE')

    def test_first_mark_is_not_reselected_for_missing_label(self):
        row=synthetic_window('KXBTC15M',m.START)
        first=row['payload']['marks'][0]
        for key in ('y','settled_at','kalshi_fetched_at','oracle_received_at'):first[key]=None
        row['payload']['marks'][1]=synthetic_mark('KXBTC15M',m.START,6,.7,1)
        row['payload']['recorded_rows']=3;row['payload']['pair_y']=None
        report=m.evaluate(export([row]))['series']['KXBTC15M']
        self.assertEqual(report['timing_strata']['3']['prelabel_pairs'],1)
        self.assertEqual(report['timing_strata']['3']['pairs_without_verified_cutoff_label'],1)
        self.assertEqual(report['timing_strata']['6']['prelabel_pairs'],0)
        row['payload']['first_minute']=6
        with self.assertRaisesRegex(ValueError,'first eligible'):m.evaluate(export([row]))

    def test_different_reference_is_not_pair(self):
        row=synthetic_window('KXBTC15M',m.START)
        row['payload']['marks'][3]['reference']=101
        with self.assertRaisesRegex(ValueError,'pair identity'):m.evaluate(export([row]))
        row['payload']['prelabel_pair']=False;row['payload']['pair_y']=None
        report=m.evaluate(export([row]))['series']['KXBTC15M']
        self.assertEqual(report['timing_strata']['3']['prelabel_pairs'],0)

    def test_label_after_cutoff_rejected(self):
        row=synthetic_window('KXBTC15M',m.START)
        row['payload']['marks'][0]['oracle_received_at']=ts(m.CUTOFF+dt.timedelta(seconds=1))
        with self.assertRaisesRegex(ValueError,'timing outside cutoff'):m.evaluate(export([row]))

    def test_duplicate_and_incomplete_export_rejected(self):
        row=synthetic_window('KXBTC15M',m.START); data=export([row])
        with self.assertRaisesRegex(ValueError,'duplicate series/window'):m.evaluate(data+[row])
        with self.assertRaisesRegex(ValueError,'incomplete window export'):m.evaluate(data[:-1])
        with self.assertRaisesRegex(ValueError,'missing one or more'):m.evaluate(data[1:])

    def test_explicit_lineage_invalid_for_legacy(self):
        row=synthetic_window('KXDOGE15M',m.START);row['payload']['explicit_target_lineage']=True
        row['payload']['marks'][0]['explicit_target_lineage_rows']=1
        with self.assertRaisesRegex(ValueError,'explicit-target receipt'):m.evaluate(export([row]))

    def test_freshness_and_bad_p_fail_closed(self):
        for key,value,regex in [('fresh_venues',1,'fresh quorum'),('p',float('nan'),'non-finite')]:
            row=synthetic_window('KXBTC15M',m.START);row['payload']['marks'][0][key]=value
            with self.assertRaisesRegex(ValueError,regex):m.evaluate(export([row]))

    def test_optional_ephemeral_sql_fixture_integration(self):
        fixture=os.getenv('HORIZON_SYNTHETIC_SQL_EXPORT')
        if not fixture:
            # Build a full independent synthetic export for the default test;
            # the optional PGlite execution artifact will be used if supplied.
            fixture_rows=export([synthetic_window('KXBTC15M',m.START)])
        else:fixture_rows=json.loads(pathlib.Path(fixture).read_text())
        result=m.evaluate(fixture_rows)
        self.assertEqual(len(result['series']),21)
        self.assertEqual(result['series']['KXBTC15M']['timing_strata']['3']['status'],'insufficient_evidence')
        if fixture:
            self.assertEqual(result['series']['KXGOLD15M']['coverage']['favorite_fresh_recorded_settlements'],1)
            self.assertEqual(result['series']['KXBTC15M']['timing_strata']['3']['pairs_without_verified_cutoff_label'],2)


if __name__=='__main__':unittest.main(verbosity=2)
