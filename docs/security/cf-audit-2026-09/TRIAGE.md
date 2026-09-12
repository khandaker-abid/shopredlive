# CF security audit triage

Source: [`REPORT.md`](REPORT.md) (Cloudflare security-audit skill, standard profile, run against `b7eaa9f`).
Details: [`FINDINGS-DETAIL.md`](FINDINGS-DETAIL.md) · open items: [`NEEDS-VALIDATION.md`](NEEDS-VALIDATION.md) · machine-readable: [`findings.json`](findings.json)

## Takeaway

Most of the findings come from one root cause: **the Express API never authenticates the caller.** Every route trusts a path `:id` or a body field (`actorId`, `senderId`, `buyerId`, `reviewerId`, `seller`). `GET /users` and `GET /db` also publish every user's id, email and `isAdmin` flag, so it is easy to impersonate anyone.

The fix order follows from that:

1. **Session auth first.** The Next login/register routes issue a signed session token; Express verifies it; the actor always comes from the token, never from the request. Every other fix builds on this.
2. **Stop leaking secrets and PII.** Use public projections, `select:false` on hashes, and stop delivering reset tokens and MFA codes as notifications. Hash passwords in a `pre('save')` hook.
3. **Ownership and role checks, route by route.** Products, orders, conversations, notifications, reviews, reports and admin actions.
4. **Abuse controls.** Lockout that an attacker can't trigger, an MFA attempt limit, a CAPTCHA on every login path, an escaped search regex, and upload auth and limits.

## Assignments

Weeks: **9/16** = first fix week, **9/23** = second fix week.

| # | Finding (fingerprint) | Sev | Owner | Week |
|---|---|---|---|---|
| 1 | Session auth foundation: signed token issued by Next auth, `requireAuth` / `requireSelf` / `requireAdmin` middleware for Express, client sends `Authorization` | root cause | Pranav | 9/16 |
| 2 | `auth:next-plaintext-password-storage`: bcrypt `pre('save')` hook | med | Pranav | 9/16 |
| 3 | `auth:secret-delivery-via-public-notification`: reset tokens and MFA codes only out-of-band | high* | Pranav | 9/16 |
| 4 | `express:user-patch-mass-assignment`: allowlist of editable profile fields | high* | Josh | 9/16 |
| 5 | `express:user-subresource-owner-not-bound`: `requireSelf` on `/user/:id*` | med | Josh | 9/16 |
| 6 | `server:response-projection-pii-disclosure`: public projections, lock down `/db` | high | Josh | 9/16 |
| 7 | `express:user-patch-response-leaks-credential-hashes`: `select:false` on secret fields | med | Josh | 9/16 |
| 8 | `express:product-owner-not-enforced` + `express:newproduct-seller-from-body` | high/med | Josh | 9/23 |
| 9 | `express:reports-action-admin-from-body-actorid`, `reports-queue-no-admin-check`, `reports-create-spoofed-reporter`, `categories-create-no-admin-check` | high/med/low | Josh | 9/23 |
| 10 | `express:review-no-participation-check` | med | Josh | 9/23 |
| 11 | `express:conversation-participant-not-enforced`, `notification-recipient-not-enforced` | high | Pranav | 9/23 |
| 12 | `express:order-patch-no-participant-or-transition-check`, `offer-contact-share-actorid-spoofable` | high/med | Pranav | 9/23 |
| 13 | `next:create-intent-body-buyerid-identity`, `next:create-intent-no-listing-state-check` | med/low | Pranav | 9/23 |
| 14 | `auth:attacker-triggerable-account-lockout`, `auth:mfa-no-attempt-limit-spoofable-rate-key`, `auth:login-captcha-bypass`, `express:legacy-register-bypasses-captcha-ratelimit`, `auth:verified-student-badge-without-email-proof` | med/low | Josh + Pranav | 9/23 |
| 15 | Needs-validation hardening: escape search regex and cap length, require auth and limits on `/upload`, add a loopback guard to the seed script | n/v | Pranav | 9/23 |

\* Withheld from `findings.json` while their severity was disputed (high vs critical); see `REPORT.md` section 0. Treated as high and fixed first.

**Rejected, nothing to fix:** `upload-unanchored-extension-filter`, `in-memory-maps-no-eviction`. Both are still worth a follow-up when the deployment work moves rate-limit state into a shared store.
