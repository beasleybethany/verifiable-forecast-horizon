import unittest
from production_http_probe import validate, URL


class ProbeTests(unittest.TestCase):
    def test_valid(self):
        validate(200, "text/html; charset=utf-8", URL, b"<html><head><title>Horizon Observatory | Kalshi Research</title></head></html>")

    def test_invalid_responses(self):
        valid = b"<html><title>Horizon Observatory | Kalshi Research</title></html>"
        for args in [
            (503, "text/html", URL, valid),
            (200, "application/json", URL, valid),
            (200, "text/html", "https://example.com/", valid),
            (200, "text/html", "https://verifiable-forecast-horizon.lovable.app/", valid),
            (200, "text/html", URL + "desk/system-health", valid),
            (200, "text/html", URL, b"<html><title>Kalshi Edge Research Desk</title></html>"),
            (200, "text/html", URL, b"<html><title>Login</title></html>"),
            (200, "text/html", URL, b""),
        ]:
            with self.subTest(args=args), self.assertRaises(ValueError):
                validate(*args)

    def test_auth_failure_reports_status_and_safe_url(self):
        valid = b"<html><title>Kalshi Edge Research Desk</title></html>"
        address = f"{URL}?token=do-not-log"
        with self.assertRaises(ValueError) as raised:
            validate(401, "text/html", address, valid)
        self.assertIn("401", str(raised.exception))
        self.assertIn("verifiable-forecast-horizon.lovable.app", str(raised.exception))
        self.assertNotIn("do-not-log", str(raised.exception))

    def test_redirect_diagnostic_hides_query_and_fragment(self):
        valid = b"<html><title>Kalshi Edge Research Desk</title></html>"
        address = "https://login.lovable.app/access?ticket=private#secret"
        with self.assertRaises(ValueError) as raised:
            validate(200, "text/html", address, valid)
        self.assertIn("https://login.lovable.app/access", str(raised.exception))
        self.assertNotIn("private", str(raised.exception))
        self.assertNotIn("secret", str(raised.exception))


if __name__ == "__main__":
    unittest.main()
