import unittest
from reconcile_checkpoints import reconcile, timestamp, ASSETS, MARKS
class ReconcileTest(unittest.TestCase):
    def test_closed_missing_separate_from_open_and_missed(self):
        a=timestamp("2026-12-21T03:00:00Z")
        b=timestamp("2026-12-21T03:15:00Z")
        rows=[{"window_end":a.isoformat(),"asset":asset,"minute":str(mark),"missed":"true" if mark==11 else "false","reason":"timing"} for asset in ASSETS for mark in MARKS if mark!=12]
        out=reconcile(rows,a,b,a)
        self.assertEqual(out["recorded"],20)
        self.assertEqual(out["paper_marked_missed"],5)
        self.assertEqual(out["prediction_marked_missed"],0)
        self.assertEqual(len(out["closed_window_missing"]),5)
        self.assertEqual(len(out["open_window_missing"]),25)
        self.assertEqual(out["by_minute"][11]["missed_with_reason"],5)
    def test_duplicate_not_silently_counted(self):
        a=timestamp("2026-12-21T03:00:00Z")
        r={"window_end":a.isoformat(),"asset":"BTC","minute":"3","missed":"true"}
        with self.assertRaises(ValueError): reconcile([r,r],a,a,a)
    def test_entire_absent_closed_window_detected(self):
        a=timestamp("2026-12-21T03:00:00Z")
        out=reconcile([],a,a,a)
        self.assertEqual(len(out["closed_window_missing"]),25)
if __name__=="__main__": unittest.main()
