# ShopRedLive: Current System

Author: Pranav. Snapshot of the architecture as it stood at the end of Spring
2026 (`main` at `b7eaa9f`), before any of this semester's deployment work.
This is the baseline every later design doc in `docs/architecture/` builds on.

Related docs: [`docs/infra/ARCHITECTURE.md`](../infra/ARCHITECTURE.md) (layer
responsibilities), [`docs/DEPLOYMENT.md`](../DEPLOYMENT.md) (the managed
Vercel/Railway/Atlas setup we documented but never actually deployed),
[`docs/UML/`](../UML/) (per-use-case sequence diagrams).

## Where it runs today

Only on our laptops. `npm run dev:all` starts both processes with
`concurrently`, and each developer runs a local `mongod`:

| Process | Port | Started by | Code |
|---|---|---|---|
| Next.js 16 (App Router) | 3000 | `npm run dev` | `src/` |
| Express 5 API | 8000 (hardcoded in `server/server.js`) | `npm run dev:server` | `server/` |
| MongoDB | 27017 | local `mongod` | URI hardcoded to `mongodb://127.0.0.1:27017/shopredlive` in `server/server.js` |

Configuration that *is* read from the environment (`.env.local`):
`NEXT_PUBLIC_BACKEND_URL`, `BACKEND_URL`, `MONGODB_URI` (Next.js side only, via
`src/lib/mongodb.js`), `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
`NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `SIGNALHOUSE_API_KEY`,
`POW_CAPTCHA_DIFFICULTY`, `LISTING_DURATION_DAYS`.

## Context / container view

![Current system: browser, Next.js :3000, Express :8000, MongoDB, uploads disk, Stripe and SignalHouse](img/current-system.png)

Source: [`diagrams/current_system.py`](diagrams/current_system.py). The same
view as Mermaid (renders inline on GitHub):

```mermaid
flowchart LR
    student(["Student<br/>browser"])

    subgraph laptop["Developer laptop (npm run dev:all)"]
      direction TB
      subgraph next["Next.js 16 :3000 (src/)"]
        pages["App Router pages<br/>src/app/**/page.js"]
        nextapi["API routes<br/>src/app/api/**/route.js"]
      end
      subgraph exp["Express 5 :8000 (server/)"]
        routes["server.js<br/>~40 REST routes"]
        svc["services/<br/>security · stripe · signalhouse"]
        uploads[("uploads/<br/>multer diskStorage")]
      end
      mongo[("MongoDB<br/>127.0.0.1:27017<br/>db shopredlive")]
    end

    stripe{{"Stripe API"}}
    sh{{"SignalHouse API"}}

    student -->|"HTML/JS, /api/auth/*,<br/>/api/payments/*, /api/security/captcha"| pages
    student --> nextapi
    student -->|"REST via NEXT_PUBLIC_BACKEND_URL<br/>GET /uploads/*"| routes
    nextapi -->|"Mongoose (MONGODB_URI)"| mongo
    nextapi -.->|"BACKEND_URL<br/>/api/products proxy"| routes
    routes --> svc
    routes -->|Mongoose| mongo
    routes --- uploads
    nextapi -->|PaymentIntents| stripe
    stripe -.->|"webhook<br/>/api/stripe/webhook"| nextapi
    svc -->|"pause payouts"| stripe
    svc -->|"channels, messages"| sh

    classDef user fill:#E3F2FD,stroke:#1565C0,color:#0D47A1,stroke-width:2px
    classDef ours fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    classDef data fill:#E8F5E9,stroke:#2E7D32,color:#1B5E20,stroke-width:2px
    classDef ext fill:#F3E5F5,stroke:#6A1B9A,color:#4A148C,stroke-width:2px
    class student user
    class pages,nextapi,routes,svc ours
    class mongo,uploads data
    class stripe,sh ext
    style laptop fill:#FFF8F8,stroke:#F07178,stroke-width:2px
    style next fill:#FFFFFF,stroke:#B71C1C
    style exp fill:#FFFFFF,stroke:#B71C1C
```

### Containers

| Container | Responsibility | Talks to |
|---|---|---|
| **Browser** | React UI (MUI), `AuthContext` keeps the logged-in user in `localStorage`, `ProofOfWorkCaptcha` solves CAPTCHA puzzles | Next.js, Express |
| **Next.js :3000** | Serves every page. Pages are thin wrappers around client components, so data is fetched from the browser, not during server rendering. Its API routes handle login, registration, password reset, CAPTCHA issuing, payment intents and the Stripe webhook | MongoDB (directly), Express (`/api/products` only), Stripe |
| **Express :8000** | The main REST API: products, users, conversations, messages, offers, orders, reviews, reports, notifications, categories, uploads | MongoDB, local disk, Stripe, SignalHouse |
| **MongoDB** | Single `shopredlive` database, 10 collections (see `server/models/`) | - |
| **uploads/ disk** | Product photos written by `multer.diskStorage` to the repo-root `uploads/`, served back by `express.static('/uploads')` | - |
| **Stripe** | PaymentIntents with destination transfers to the seller's connected account; dispute webhooks | Next.js webhook route |
| **SignalHouse** | Messaging channel per conversation (`createChannel`, `sendMessage`) | - |

## Request flow overview

There are three different paths a request can take, and which one is used
depends on the feature, not on a single rule:

1. **Browser to Express, directly (most traffic).** Components such as
   `ProductGrid`, `ProductDetail`, `SellForm`, `Messages`, `Profile` and
   `NotificationBell` call `${NEXT_PUBLIC_BACKEND_URL}/...` with `fetch`.
   CORS is open (`app.use(cors())`) so the cross-origin call from :3000 to
   :8000 works. Images come back as `/uploads/<file>` paths and the UI prefixes
   them with the backend URL.
2. **Browser to Next.js API route to MongoDB.** Security-sensitive flows live
   in Next.js: `/api/auth/login`, `/api/auth/register`,
   `/api/auth/password-reset`, `/api/security/captcha`,
   `/api/payments/create-intent`, `/api/orders/[id]/return-request` and
   `/api/stripe/webhook`. They use their own Mongoose models (`src/models/`)
   and a copy of the security helpers (`src/lib/security.js`).
3. **Browser to Next.js API route to Express.** Only `/api/products` and
   `/api/products/[id]` proxy to Express using the server-side `BACKEND_URL`.
   The remaining `/api/*` routes (`users`, `orders`, `offers`, `messages`,
   ...) are older stubs backed by an in-memory object in
   `src/app/api/_utils.js` and are not used by the UI.

```mermaid
sequenceDiagram
    autonumber
    actor S as Student
    participant B as Browser (React)
    participant N as Next.js :3000
    participant E as Express :8000
    participant M as MongoDB
    participant ST as Stripe

    S->>B: open /
    B->>N: GET / (page bundle)
    N-->>B: HTML + JS
    B->>E: GET /products?page=1&limit=20
    E->>M: expire old listings, find active, populate seller/category
    M-->>E: products
    E-->>B: { products, total, pages }
    S->>B: log in
    B->>N: GET /api/security/captcha?purpose=login
    N-->>B: PoW challenge
    B->>N: POST /api/auth/login (email, password, captcha)
    N->>M: find user, check lock, bcrypt compare, device check
    N-->>B: user (or mfaRequired)
    B->>B: AuthContext.login() saves user to localStorage
    S->>B: Buy now
    B->>N: POST /api/payments/create-intent
    N->>M: velocity + triangulation checks, create Order
    N->>ST: paymentIntents.create(transfer_data.destination)
    ST-->>N: client_secret
    N-->>B: client_secret
    B->>ST: confirm payment (Stripe Elements)
```

## Things worth knowing before we deploy

- The MongoDB URI and port in `server/server.js` are hardcoded, so the
  Express process can't be pointed anywhere but a local `mongod` without a
  code change. The Next.js side already reads `MONGODB_URI`.
- Uploaded images live on the local filesystem of whatever machine runs
  Express.
- Rate-limit buckets, CAPTCHA challenges and MFA challenge records are kept in
  in-process `Map`s (`server/services/security.js`, `src/lib/security.js`),
  so they reset on restart and are not shared between the Next.js and Express
  processes.
- Both Next.js and Express open their own Mongoose connections to the same
  database.
