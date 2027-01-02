// Certificate checks must remain enabled in the browser context. This helper
// describes the actual navigation, not whether a browser option was configured.
export function smokeNavigationEvidence(expected, actual) {
  const expectedUrl = new URL(expected);
  const actualUrl = actual ? new URL(actual) : null;
  const navigationMatchesOrigin = actualUrl?.origin === expectedUrl.origin;
  return {
    browserEngine: "chromium",
    navigationMatchesOrigin,
    transport: actualUrl?.protocol ?? null,
    tlsVerification: expectedUrl.protocol === "http:" ? null : navigationMatchesOrigin && actualUrl.protocol === "https:",
  };
}
