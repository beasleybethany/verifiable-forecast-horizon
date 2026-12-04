import unittest
from production_http_probe import validate, URL

class ProbeTests(unittest.TestCase):
    def test_valid(self):
        validate(200, "text/html; charset=utf-8", URL, b"<html><head><title>Kalshi Edge Research Desk</title></head></html>")

    def test_redesigned_title(self):
        validate(200, "text/html; charset=utf-8", URL, b"<html><title>Horizon Observatory | Kalshi Research</title></html>")

    def test_invalid_responses(self):
        valid = b"<html><title>Kalshi Edge Research Desk</title></html>"
        for args in [
            (503, "text/html", URL, valid),
            (200, "application/json", URL, valid),
            (200, "text/html", "https://example.com/", valid),
            (200, "text/html", URL, b"<html><title>Login</title></html>"),
            (200, "text/html", URL, b""),
        ]:
            with self.subTest(args=args), self.assertRaises(ValueError):
                validate(*args)

if __name__ == "__main__":
    unittest.main()
