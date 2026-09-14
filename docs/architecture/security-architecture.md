# Security Architecture

Author: Pranav. Where the trust boundaries are in ShopRedLive and which
security check runs at which point in a request. This documents the layers
that already exist in the code; it is not a threat model or audit.

Code: `src/lib/security.js` (used by Next.js API routes),
`server/services/security.js` (same functions, CommonJS, used by Express),
`src/components/ProofOfWorkCaptcha.js`, `src/lib/stripe.js`,
`server/models/users.js`, `server/models/order.js`.

## Trust boundaries

![Trust boundaries with each security check drawn as a badge where it runs](img/security-architecture.png)

Source: [`diagrams/security_architecture.py`](diagrams/security_architecture.py).
Each badge is one layer from the table below, in the order it runs. Mermaid
version of the boundaries:

```mermaid
flowchart LR
    subgraph tb0["Boundary 0: untrusted client"]
      browser["Browser<br/>React UI · PoW solver<br/>AuthContext (localStorage)"]
    end

    subgraph tb1["Boundary 1: our servers"]
      direction TB
      next["Next.js API routes :3000<br/>auth · captcha · payments · webhook"]
      exp["Express :8000<br/>REST API · uploads"]
    end

    subgraph tb2["Boundary 2: data"]
      mongo[("MongoDB<br/>users · orders · ...")]
      disk[("uploads/")]
    end

    subgraph tb3["Boundary 3: third parties"]
      stripe{{"Stripe"}}
      sh{{"SignalHouse"}}
    end

    browser -->|"HTTP (localhost in dev)"| next
    browser -->|"CORS, NEXT_PUBLIC_BACKEND_URL"| exp
    next -->|"Mongoose"| mongo
    exp -->|"Mongoose"| mongo
    exp --> disk
    next -->|"STRIPE_SECRET_KEY"| stripe
    stripe -->|"signed webhook<br/>STRIPE_WEBHOOK_SECRET"| next
    exp -->|"SIGNALHOUSE_API_KEY"| sh

    classDef client fill:#E3F2FD,stroke:#1565C0,color:#0D47A1,stroke-width:2px
    classDef ours fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    classDef data fill:#E8F5E9,stroke:#2E7D32,color:#1B5E20,stroke-width:2px
    classDef ext fill:#F3E5F5,stroke:#6A1B9A,color:#4A148C,stroke-width:2px
    class browser client
    class next,exp ours
    class mongo,disk data
    class stripe,sh ext
    style tb0 fill:#F5F9FF,stroke:#1565C0,stroke-width:2px,stroke-dasharray:6 4
    style tb1 fill:#FFF8F8,stroke:#B71C1C,stroke-width:2px,stroke-dasharray:6 4
    style tb2 fill:#F4FBF4,stroke:#2E7D32,stroke-width:2px,stroke-dasharray:6 4
    style tb3 fill:#FBF5FC,stroke:#6A1B9A,stroke-width:2px,stroke-dasharray:6 4
```

| Boundary | What crosses it | What we rely on |
|---|---|---|
| 0 -> 1 | Every HTTP request from the browser | Server-side checks below; the browser is never trusted to enforce anything |
| 1 -> 2 | Mongoose queries | Schema validation (types, enums, `min`/`max`, `maxLength`), database only reachable from the servers |
| 1 -> 3 | Outbound API calls | API keys from environment variables only, never sent to the browser (except the Stripe *publishable* key) |
| 3 -> 1 | Stripe webhook | Signature check with `stripe.webhooks.constructEvent` |

## The security layers

| # | Layer | Code | Runs in | Applied to |
|---|---|---|---|---|
| 1 | Rate limiting | `checkRateLimit()` | Next.js + Express | login, register, password reset |
| 2 | Proof-of-work CAPTCHA | `issueCaptchaChallenge()` / `verifyCaptchaChallenge()` + `ProofOfWorkCaptcha.js` | Next.js (browser solves) | login, register, password reset |
| 3 | Account lockout | `failedLoginAttempts`, `lockUntil`, `user.isLocked()` | Next.js + Express | login |
| 4 | Moderation gate | `user.moderation.status` | Next.js + Express | login |
| 5 | Device fingerprint + MFA | `buildDeviceFingerprint()`, `loginRiskSummary()`, `createMfaChallenge()`, `verifyMfaChallenge()` | Next.js + Express | login |
| 6 | Transaction velocity | `checkTransactionVelocity()` | Next.js | `POST /api/payments/create-intent` |
| 7 | Triangulation fraud | `detectTriangulationFraud()` | Next.js | `POST /api/payments/create-intent` |
| 8 | Payout holds | `pauseSellerPayouts()` | Next.js + Express | disputes, refunds, return requests |
| 9 | Webhook signature | `createStripeWebhookEvent()` | Next.js | `POST /api/stripe/webhook` |

Passwords are stored as bcrypt hashes (`UserSchema.methods.validatePassword`),
and password-reset tokens and MFA codes are stored only as SHA-256 hashes
(`passwordResetTokenHash`, `mfa.codeHash`).

### 1. Rate limiting

Fixed-window counter in an in-process `Map`. The key is
`<name>:<client IP>:<first 12 hex of sha256(email:user-agent)>`, where the IP
comes from the first `X-Forwarded-For` entry or the socket address.

| Bucket name | Where | Window | Max |
|---|---|---|---|
| `auth-login` | `/api/auth/login` | 15 min | 8 |
| `auth-register` | `/api/auth/register` | 1 h | 6 |
| `password-reset-request` | `POST /api/auth/password-reset` | 1 h | 6 |
| `password-reset-confirm` | `PATCH /api/auth/password-reset` | 1 h | 8 |
| `backend-login` | Express `POST /users/verify-login` | 15 min | 8 |

Over the limit returns `429` (the Next.js login route also sets
`Retry-After`).

### 2. Proof-of-work CAPTCHA

1. The form calls `GET /api/security/captcha?purpose=<login|register|password-reset>`.
   The server stores `{challenge, purpose, difficulty, expiresAt}` under a random
   `challengeId` (10 minute expiry). Difficulty is `POW_CAPTCHA_DIFFICULTY`.
2. `ProofOfWorkCaptcha.js` brute-forces a `nonce` in the browser with Web
   Crypto until `sha256("<challenge>:<nonce>")` starts with `difficulty` zero
   hex digits.
3. The form posts `{challengeId, nonce, digest}` with the request. The server
   recomputes the hash, checks prefix, purpose and expiry, and deletes the
   challenge so it can only be used once.

On login the CAPTCHA is checked on the first step only; the MFA follow-up
request (which carries `mfaChallengeId`) skips it.

### 3. Account lockout

Each wrong password increments `failedLoginAttempts`; at 5 the account gets
`lockUntil = now + 30 min` and login returns `423 Locked` until then. A
successful login or a completed password reset clears both fields.

### 4. Moderation gate

After the password check, `moderation.status === 'banned'` returns `403`, and
`suspended` returns `403` until `suspendedUntil` has passed.

### 5. Device fingerprint and MFA

- Fingerprint: first 32 hex chars of
  `sha256(user-agent | accept-language | sec-ch-ua | sec-ch-ua-platform | ip)`.
- `loginRiskSummary()` requires MFA when the fingerprint isn't one of the
  user's trusted `knownDevices`, or the IP or the derived geo
  (`deriveGeoFromIp`) differs from the last login.
- `createMfaChallenge()` generates a 6-digit code valid for 10 minutes, stores
  only its hash on the user (`mfa.*`) and in memory, and sends the code to the
  user as a `system` notification. The client re-submits with
  `mfaChallengeId` + `mfaCode`.
- On success `updateKnownDevice()` records the device, IP and geo, and a
  "new device sign-in" notification is created if the device was new. Users
  can see and revoke devices on their profile (`GET /user/:id/devices`,
  `PATCH /user/:id/devices/revoke`).

### 6. Transaction velocity

Before a PaymentIntent is created, the buyer's orders from the last 30
minutes are loaded. Orders priced at or above
`HIGH_VALUE_TRANSACTION_THRESHOLD` (default 75) count as high value. If there
are already 2 or more, or the total high-value spend including this purchase
reaches `threshold x 3`, the request is rejected with `429`, no order is
created, and the seller gets a notification.

### 7. Triangulation fraud

`detectTriangulationFraud()` compares the shipping address country/state with
the geo derived from the buyer's IP. A mismatch adds `triangulation_fraud` to
`order.fraudFlags`, sets `riskScore` to 80 and creates the order as
`under_review` instead of `pending_payment`; the seller is notified. The
PaymentIntent is still created, with the risk flags in its metadata.

### 8. Payout holds

`pauseSellerPayouts()` sets `stripe.payoutsHeldUntil` (14 days) and
`payoutsHeldReason` on the seller, and switches the seller's connected Stripe
account to a manual payout schedule. Triggers: a `charge.dispute.created`
webhook, an order moved to `disputed`/`refunded` through Express
`PATCH /orders/:id`, and `POST /api/orders/[id]/return-request`.

### 9. Stripe webhook signature

`/api/stripe/webhook` reads the raw body and verifies the `stripe-signature`
header against `STRIPE_WEBHOOK_SECRET` before acting on the event. The route
is `force-dynamic` so it is never cached.

## Login: where each check sits

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant N as Next.js /api/auth/login
    participant M as MongoDB

    B->>N: GET /api/security/captcha?purpose=login
    N-->>B: challengeId, challenge, difficulty
    B->>B: solve PoW (Web Crypto SHA-256)
    B->>N: POST email, password, captcha
    rect rgb(255, 243, 224)
    Note over N: 1. rate limit (auth-login 8 / 15 min)
    Note over N: 2. verify CAPTCHA (single use)
    end
    N->>M: find user by email
    rect rgb(253, 236, 236)
    Note over N: 3. lockout check (423)
    Note over N: bcrypt compare, failed -> attempts++ / lock at 5
    Note over N: 4. banned / suspended (403)
    end
    rect rgb(227, 242, 253)
    Note over N: 5. fingerprint + IP/geo risk
    end
    alt new device or IP/geo change
        N->>M: save mfa challenge + notification with code
        N-->>B: mfaRequired, mfaChallengeId
        B->>N: POST email, password, mfaChallengeId, mfaCode
        N->>N: verify code hash + expiry
    end
    N->>M: reset attempts, update knownDevices
    N-->>B: user (password, reset token and code hash removed)
```

## Where state lives

| State | Stored in |
|---|---|
| Rate-limit buckets, CAPTCHA challenges, MFA challenge records | In-process `Map`s, one set per server process (Next.js and Express each have their own) |
| Lockout counters, known devices, last login IP/geo, MFA hash | `users` collection |
| Fraud flags, risk score, buyer IP/geo | `orders` collection |
| Payout holds | `users.stripe.*` and the Stripe connected account |
