import unittest
from production_http_probe import validate, URL

class ProbeTests(unittest.TestCase):
    def test_canonical_render_target(self):
        self.assertEqual(URL, "https://horizon-observatory.onrender.com/")

    def test_valid(self):
        validate(200, "text/html; charset=utf-8", URL, b"<html><head><title>Horizon Observatory | Kalshi Research</title></head></html>")

    def test_invalid_responses(self):
        valid = b"<html><title>Horizon Observatory | Kalshi Research</title></html>"
        for args in [
            (503, "text/html", URL, valid),
            (200, "application/json", URL, valid),
            (200, "text/html", "https://example.com/", valid),
            (200, "text/html", "https://verifiable-forecast-horizon.lovable.app/", valid),
            (200, "text/html", "https://verifiable-forecast-horizon-five.vercel.app/", valid),
            (200, "text/html", URL + "desk/system-health", valid),
            (200, "text/html", URL, b"<html><title>Kalshi Edge Research Desk</title></html>"),
            (200, "text/html", URL, b"<html><title>Login</title></html>"),
            (200, "text/html", URL, b""),
        ]:
            with self.subTest(args=args), self.assertRaises(ValueError):
                validate(*args)

if __name__ == "__main__":
    unittest.main()
