# Locally served font provenance

Retrieved 2027-01-02, UTC. The existing Google Fonts stylesheet requested IBM Plex Sans and JetBrains Mono, normal style, weights 400/500/600/700. Google’s variable range stylesheet for 400–700 returned exactly the same 12 distinct WOFF2 URLs as the original four-weight stylesheet (IBM Plex Sans v23, JetBrains Mono v24). Every downloaded binary is unmodified. The local CSS uses those same six Unicode ranges per family, normal style, 400–700, and `font-display: swap`. Font family fallbacks are unchanged.

The source CSS endpoint is `https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400..700&family=JetBrains+Mono:wght@400..700&display=swap`. This URL is documentation only; the application no longer loads Google Fonts CSS or WOFF2 at runtime. Production CSP is not changed. Assets are imported by Vite with `?no-inline` so every subset receives a hashed filename (including the small Cyrillic-extended subset). No runtime dependency is added.

## License and source

The full, unmodified SIL Open Font License 1.1 text for each family is published at `/fonts-licenses/`; both licenses were retrieved from the official Google Fonts repo pinned at `d50d12f162efc7bde4ce60f64b03949c56c9f317`. See [IBM Plex Sans license](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/ibmplexsans/OFL.txt) and [JetBrains Mono license](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/jetbrainsmono/OFL.txt). IBM’s copyright notice includes the reserved font name Plex. Neither font software nor embedded names were altered.

Exact source URLs, lengths and SHA256 digests for all binary/font license files are recorded in `docs/fonts-provenance.json`.

| Typeface | Subset | WOFF2 bytes |
|---|---|---:|
| IBM Plex Sans | cyrillic-ext | 23,568 |
| IBM Plex Sans | cyrillic | 29,512 |
| IBM Plex Sans | greek | 19,500 |
| IBM Plex Sans | vietnamese | 13,160 |
| IBM Plex Sans | latin-ext | 30,964 |
| IBM Plex Sans | latin | 45,712 |
| JetBrains Mono | cyrillic-ext | 1,640 |
| JetBrains Mono | cyrillic | 8,872 |
| JetBrains Mono | greek | 6,836 |
| JetBrains Mono | vietnamese | 5,888 |
| JetBrains Mono | latin-ext | 11,624 |
| JetBrains Mono | latin | 31,432 |

Full vendored font transfer ceiling: 228,708 bytes (all 12 subsets). Latin subsets alone: 77,144 bytes. Browsers fetch only required subsets. This records sizes, not a measured production page-load speedup.
