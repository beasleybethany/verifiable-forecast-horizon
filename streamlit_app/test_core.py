import unittest
from datetime import datetime, timezone

from core import (
    ASSETS,
    assess_spot_snapshot,
    fresh_contiguous_lookback,
    is_current_15m_market,
    no_signal_reasons,
    parse_utc,
    quote_is_fresh,
    select_unique_current_market,
    verified_yes_direction,
)


class ResearchCoreTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc).timestamp()
        self.market = {
            "ticker": "KXBTC15M-26DEC191200",
            "status": "open",
            "market_type": "binary",
            "strike_type": "greater_or_equal",
            "open_time": "2026-12-19T11:45:00Z",
            "close_time": "2026-12-19T12:00:00Z",
            "rules_primary": "The market resolves to Yes if the index is at least the reference value.",
        }

    def test_parse_utc_rejects_naive_and_malformed_time(self):
        self.assertIsNone(parse_utc("2026-12-19T11:45:00"))
        self.assertIsNone(parse_utc("not a timestamp"))
        self.assertIsNotNone(parse_utc("2026-12-19T11:45:00Z"))

    def test_current_market_requires_exact_series_binary_and_15_minutes(self):
        self.assertTrue(is_current_15m_market(self.market, "KXBTC15M", self.now - 1))
        self.assertFalse(is_current_15m_market(self.market, "KXETH15M", self.now - 1))
        self.assertFalse(is_current_15m_market({**self.market, "market_type": "scalar"}, "KXBTC15M", self.now - 1))
        self.assertFalse(is_current_15m_market({**self.market, "close_time": "2026-12-19T12:15:00Z"}, "KXBTC15M", self.now - 1))
        self.assertFalse(is_current_15m_market(self.market, "KXBTC15M", "invalid"))

    def test_ambiguous_current_contract_is_rejected(self):
        self.assertIsNone(select_unique_current_market([self.market, self.market.copy()], "KXBTC15M", self.now - 1))
        self.assertEqual(select_unique_current_market([self.market], "KXBTC15M", self.now - 1), self.market)

    def test_rules_mapping_is_explicit(self):
        self.assertEqual(verified_yes_direction(self.market, "KXBTC15M")[0], "UP")
        down = {**self.market, "strike_type": "less", "rules_primary": "Resolves to Yes if the value is below the reference."}
        self.assertEqual(verified_yes_direction(down, "KXBTC15M")[0], "DOWN")
        unknown = {**self.market, "rules_primary": "The outcome is determined according to these rules."}
        self.assertIsNone(verified_yes_direction(unknown, "KXBTC15M")[0])

    def test_quote_freshness_rejects_stale_future_and_bad_values(self):
        self.assertTrue(quote_is_fresh(self.now - 2, self.now - 1, self.now))
        self.assertFalse(quote_is_fresh(self.now - 5, self.now - 1, self.now))
        self.assertFalse(quote_is_fresh(self.now + 1, self.now, self.now))
        self.assertFalse(quote_is_fresh(None, self.now, self.now))

    def test_cached_quote_becomes_stale_and_spread_is_checked(self):
        quotes = [
            {"source": "coinbase", "price": 100, "event_at": self.now - 1, "received_at": self.now - 0.5, "latency": 0.1},
            {"source": "kraken", "price": 100.05, "event_at": self.now - 1, "received_at": self.now - 0.5, "latency": 0.1},
            {"source": "bitstamp", "price": 100.02, "event_at": self.now - 1, "received_at": self.now - 0.5, "latency": 0.1},
        ]
        current = assess_spot_snapshot(quotes, self.now)
        self.assertTrue(current["eligible"])
        later = assess_spot_snapshot(quotes, self.now + 5)
        self.assertFalse(later["eligible"])
        disagreement = [dict(q) for q in quotes]
        disagreement[1]["price"] = 101
        self.assertFalse(assess_spot_snapshot(disagreement, self.now)["eligible"])

    def test_lookback_requires_closed_contiguous_and_aligned_bars(self):
        bars = []
        for i in range(62):
            start_ms = int((self.now - 60 - (61 - i) * 60) * 1000)
            bars.append({"t": start_ms, "open": 100, "high": 102, "low": 99, "close": 101, "volume": 1})
        self.assertTrue(fresh_contiguous_lookback(bars, self.now)[0])
        self.assertFalse(fresh_contiguous_lookback([*bars[:30], *bars[31:]], self.now)[0])
        malformed = [*bars[:60], {"t": "bad", "open": 100, "high": 102, "low": 99, "close": 101, "volume": 1}]
        self.assertFalse(fresh_contiguous_lookback(malformed, self.now)[0])
        unaligned = [*bars[:-1], {**bars[-1], "t": bars[-1]["t"] + 1}]
        self.assertFalse(fresh_contiguous_lookback(unaligned, self.now)[0])

    def test_missing_model_or_any_failed_gate_is_no_signal(self):
        reasons = no_signal_reasons(
            market_verified=True, spot_fresh=True, candles_fresh=True,
            model_validated=False, fee_verified=True, seconds_left=240, net_edge=None,
        )
        self.assertTrue(any("validated model" in reason for reason in reasons))
        self.assertTrue(any("Forecast calculation" in reason for reason in reasons))
        self.assertTrue(any("cannot be verified" in reason for reason in reasons))
        self.assertEqual(len(ASSETS), 5)


if __name__ == "__main__":
    unittest.main()
