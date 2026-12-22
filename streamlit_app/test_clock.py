import unittest
from core import window_clock, refresh_due


class ClockTests(unittest.TestCase):
    def test_decision_boundaries(self):
        for remaining, expected in [(330.1, "Waiting"), (330, "Research window"),
                                    (180, "Research window"), (179.9, "Window passed")]:
            self.assertEqual(window_clock(remaining)[1], expected)

    def test_clock(self):
        self.assertEqual(window_clock(0.2)[0], "00:01")
        self.assertEqual(window_clock(900)[0], "15:00")
        self.assertEqual(window_clock(0), ("00:00", "Expired"))
        self.assertEqual(window_clock(-1)[1], "Expired")
        for invalid in [None, float("nan"), float("inf"), 901, True]:
            self.assertEqual(window_clock(invalid), ("—", "Unavailable"))

    def test_cadence(self):
        self.assertFalse(refresh_due(False, None, 100))
        self.assertTrue(refresh_due(True, None, 100))
        self.assertFalse(refresh_due(True, 100, 129.9))
        self.assertTrue(refresh_due(True, 100, 130))
        self.assertFalse(refresh_due(True, 100, 99))
