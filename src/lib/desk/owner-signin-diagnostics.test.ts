import { describe, expect, it } from "vitest";
import { ownerSignInMessage } from "./owner-signin-diagnostics";

describe("owner sign-in safe diagnostics", () => {
  it("identifies connection, rate-limit, configuration and service failures", () => {
    expect(ownerSignInMessage({name:"AuthRetryableFetchError",status:0})).toContain("AUTH-CONNECTION");
    expect(ownerSignInMessage({status:429})).toContain("AUTH-LIMIT");
    expect(ownerSignInMessage({code:"over_email_send_rate_limit"})).toContain("AUTH-LIMIT");
    expect(ownerSignInMessage({code:"otp_disabled"})).toContain("AUTH-CONFIG");
    expect(ownerSignInMessage({status:500})).toContain("AUTH-SERVICE");
  });
  it("does not distinguish account existence or eligibility", () => {
    const generic = ownerSignInMessage(null);
    for (const code of ["user_not_found","email_not_confirmed","email_address_not_authorized","user_banned","signup_disabled","invalid_credentials"]) {
      expect(ownerSignInMessage({status:403,code,message:"private account data"})).toBe(generic);
    }
  });
  it("never returns raw error messages or unknown fields", () => {
    for (const error of [new Error("PRIVATE_TOKEN"),{status:500,message:"PRIVATE_TOKEN"},{code:"PRIVATE_TOKEN"},null,undefined,"PRIVATE_TOKEN"]) {
      expect(ownerSignInMessage(error)).not.toContain("PRIVATE_TOKEN");
    }
  });
});
