"""Read-only public production HTTP smoke probe; not a deployment attestation."""
from html.parser import HTMLParser
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
import sys
import time

URL = "https://verifiable-forecast-horizon-five.vercel.app/"
MAX_BYTES = 2_000_000


class Document(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_title = False
        self.title = []
        self.html = False

    def handle_starttag(self, tag, attrs):
        if tag == "title":
            self.in_title = True
        if tag == "html":
            self.html = True

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title.append(data)


def safe_url(url):
    """Keep useful redirect diagnostics without logging query strings or credentials."""
    try:
        parsed = urlsplit(url)
        host = parsed.hostname
        port = parsed.port
    except ValueError:
        return "<invalid URL>"
    if not parsed.scheme or not host:
        return "<invalid URL>"
    if ":" in host and not host.startswith("["):
        host = f"[{host}]"
    authority = f"{host}:{port}" if port else host
    return f"{parsed.scheme}://{authority}{parsed.path or '/'}"


def validate(status, content_type, final_url, raw):
    if status != 200:
        raise ValueError(f"Expected HTTP 200, got {status} at {safe_url(final_url)}")
    target, actual = urlsplit(URL), urlsplit(final_url)
    if (actual.scheme, actual.netloc, actual.path) != (target.scheme, target.netloc, target.path):
        raise ValueError(f"Unexpected final URL: {safe_url(final_url)}")
    if content_type.split(";")[0].strip().lower() != "text/html":
        raise ValueError("Expected HTML")
    if not raw or len(raw) > MAX_BYTES:
        raise ValueError("Empty or oversized response")
    doc = Document()
    doc.feed(raw.decode("utf-8", errors="replace"))
    if not doc.html or " ".join(doc.title).strip() != "Horizon Observatory | Kalshi Research":
        raise ValueError("Expected research desk HTML title missing")


def probe():
    req = Request(URL, headers={"Accept": "text/html", "Cache-Control": "no-cache", "User-Agent": "Forecast-Production-Smoke/1"})
    for attempt in range(2):
        try:
            with urlopen(req, timeout=15) as response:
                validate(response.status, response.headers.get("Content-Type", ""), response.geturl(), response.read(MAX_BYTES + 1))
            print("PASS: production HTTP 200 and expected HTML title. Deployed SHA, browser runtime and backend correctness remain unverified.")
            return 0
        except HTTPError as exc:
            detail = f"HTTP request failed: {exc.code} at {safe_url(exc.geturl())}"
            if exc.code in (401, 403):
                detail += " (production requires authorization)"
            print(detail)
            if exc.code not in (502, 503, 504) or exc.headers.get("Retry-After") or attempt:
                return 1
        except (URLError, TimeoutError):
            print("Production request failed at transport layer")
            if attempt:
                return 1
        except ValueError as exc:
            print(f"Invalid production response: {exc}")
            return 1
        time.sleep(5)
    return 1


if __name__ == "__main__":
    sys.exit(probe())
