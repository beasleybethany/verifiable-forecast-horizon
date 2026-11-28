# Owner-only research desk: scope and legal questions for counsel

Status: proposed documentation, 2026-11-28. This supersedes the prior multi-user live-account proposal in its entirety. No runtime feature, account onboarding, credential storage, permissions, fee collection, or execution is introduced.

## Current product boundary
- Live and Demo trading are owner-only, on the owner's own Kalshi account. Off is default; Demo uses mock funds and separate credentials; Live remains locked behind all existing readiness gates and typed owner confirmation. Execution is not currently enabled. No public execution, custody, deposits, withdrawals, Stripe or transfers.
- Other visitors receive the same public, non-personalized research desk: contract probabilities with uncertainty and sample sizes, evidence, methodology, limitations and audited track record. No tailored financial advice or order endpoints. Proposed disclosure: "Research only, not a recommendation. Predictions may be wrong. Past or paper results do not establish future returns." Missing evidence is unavailable, not fabricated. No claim of legal compliance, profitability, or authorization is made.
- Do not build or collect other users' Kalshi keys, passwords, order authority, encryption/storage, account connections, or per-user execution/risk controls. Do not resell or redistribute Kalshi API market data beyond documented permission. Review current display/export/retention rights with counsel and Kalshi; flag any uncertain feature and hold expansion for explicit approval. Public research endpoints remain read-only; private owner data and keys must never be exposed.

## Queue — after item 9
10. Deferred multi-user Kalshi connection concept (scoped keys, encrypted storage, per-user risk limits): **blocked**, not authorized for implementation. Any future separately authorized proposal must default OFF and be Demo-only unless the owner revises the owner-only boundary, obtains written Kalshi authorization and legal review, and explicitly approves a separate release. No third-party live connection plan. Do not implement credential collection or storage under this document, even behind a feature flag. Demo is not a waiver of legal or security requirements.

## Open legal questions for counsel
1. Kalshi Developer Agreement scope, including third-party facilitation, permitted use and data redistribution: review sections 3.1/3.2 and current applicable terms. https://kalshi-public-docs.s3.amazonaws.com/Kalshi-Developer-Agreement.pdf . Confirm what data may be displayed publicly, transformed, exported, retained, monetized or shared; request written permission where required. Do not infer permission merely because an API is accessible.
2. CFTC advisor status for the public research product: determine whether publishing identical, non-personalized probability research, signals, methodology, and audited outcomes constitutes regulated activity, and what exemptions, disclosures, recordkeeping or registration may apply. https://www.cftc.gov/IndustryOversight/Intermediaries/index.htm . No determination of compliance is made.
3. Subscription pricing and compensation: counsel must review any paid research subscription, advertising, referral revenue, fees, marketing and conflicts of interest, and how data-license terms affect pricing. No billing, checkout, subscription or price is implemented or authorized here.
4. State law and geographic eligibility: research-service restrictions, marketing, consumer protection, privacy, and applicable jurisdiction; confirm with counsel.
5. Security, privacy and retention: verify handling and retention of any owner credential, public data, incident records and research exports; no third-party credential collection.
6. Demo environment and key scopes are documented at https://docs.kalshi.com/getting_started/demo_env and https://docs.kalshi.com/api-reference/api-keys/get-api-keys . Documentation is not authorization to serve third-party accounts.

## Release order
Finish #120/#129, #110, #117 (explicit approval), #122 and validated model, then owner-only module and evidence/reliability roadmap in approved order. Preserve owner-only access and all execution safeguards. No new data-redistribution feature or public legal claim. This file is an internal counsel-review document, not a published legal opinion.

## Rollback
Close draft or revert documentation commit. No database, secrets, runtime or production settings changed.
