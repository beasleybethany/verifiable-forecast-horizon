// Only fixed, non-sensitive error categories may reach the public sign-in form.
// Do not reveal account eligibility, raw provider errors, tokens, or email addresses.
export function ownerSignInMessage(error: unknown): string {
  const generic = "Sign-in unavailable. Check the email and contact the site administrator if this persists.";
  if (!error || typeof error !== "object") return generic;
  const e = error as { name?: unknown; status?: unknown; code?: unknown };
  if (e.name === "AuthRetryableFetchError" && (e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504)) {
    return "Sign-in service temporarily unreachable (AUTH-CONNECTION). Try again later.";
  }
  if (e.status === 429 || e.code === "over_request_rate_limit" || e.code === "over_email_send_rate_limit") {
    return "Sign-in temporarily unavailable (AUTH-LIMIT). Avoid repeated requests and try again later.";
  }
  if (typeof e.status === "number" && e.status >= 500 && e.status <= 599) {
    return "Sign-in service unavailable (AUTH-SERVICE). Contact the site administrator.";
  }
  if (e.code === "otp_disabled" || e.code === "email_provider_disabled") {
    return "Email sign-in unavailable (AUTH-CONFIG). Contact the site administrator.";
  }
  return generic;
}
