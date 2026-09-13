# Web Platform (Next.js frontend)

Author: Josh. How the frontend in `src/` is put together: which pages exist,
which backend each feature talks to, and where auth state and the client-side
cache sit. System-level context is in [`current-system.md`](current-system.md).

## Layout of `src/`

| Path | What lives there |
|---|---|
| `src/app/layout.js` | Root layout: MUI `AppRouterCacheProvider` -> `AuthProvider` -> `ThemeProvider` wrap every page |
| `src/app/**/page.js` | App Router pages (one folder per route) |
| `src/app/api/**/route.js` | Next.js Route Handlers (server side, Node runtime) |
| `src/components/` | UI components; almost all data fetching happens here, in the browser |
| `src/context/AuthContext.js` | Logged-in user state, persisted to `localStorage` |
| `src/lib/api.js` | Small fetch wrapper with a 60 s in-memory cache |
| `src/lib/mongodb.js`, `src/models/` | Mongoose connection + models used only by API routes |
| `src/lib/security.js`, `src/lib/stripe.js` | Server-side helpers for API routes (CAPTCHA, rate limit, MFA, Stripe) |

## Page map (App Router)

```mermaid
flowchart TB
    root["layout.js<br/>AuthProvider + ThemeProvider"]

    root --> home["/ <br/>page.js<br/>Header · Sidebar · ProductGrid · RecentlyViewed"]
    root --> listing["/listing/[id]<br/>ProductDetail"]
    root --> sell["/sell<br/>SellForm"]
    root --> messages["/messages<br/>Messages"]
    root --> profile["/profile<br/>Profile"]
    root --> checkout["/checkout?productId=<br/>StripeCheckoutForm"]
    root --> admin["/admin/moderation<br/>AdminModeration"]
    root --> login["/login"]
    root --> signup["/signup"]
    root --> forgot["/forgot-password"]
    root --> reset["/reset-password"]

    home -->|"click card"| listing
    listing -->|"Buy now"| checkout
    listing -->|"Message seller"| messages

    classDef layout fill:#B71C1C,stroke:#7F0000,color:#FFFFFF,stroke-width:2px
    classDef authed fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    classDef guest fill:#E3F2FD,stroke:#1565C0,color:#0D47A1,stroke-width:2px
    class root layout
    class home,listing,sell,messages,profile,checkout,admin authed
    class login,signup,forgot,reset guest
```

Red pages need a logged-in user, blue pages are for logged-out users.

| Route | Guard | Main component | Data comes from |
|---|---|---|---|
| `/` | redirect to `/login` in `page.js` if no user | `ProductGrid`, `Sidebar` | Express `/products`, `/products/search`, `/categories` |
| `/listing/[id]` | none (actions redirect to `/login`) | `ProductDetail` | Express `/product/:id`, `/products/seller/:id`, `/products/related/:id`, `/reviews/user/:id` |
| `/sell` | `ProtectedRoute requireAuth` | `SellForm` | Express `/categories`, `/upload`, `/newProduct` |
| `/messages` | `ProtectedRoute requireAuth` | `Messages` | Express `/conversations/:userId`, `/conversation/:id/messages` |
| `/profile` | `ProtectedRoute requireAuth` | `Profile` | Express `/user/:id`, `/orders/user/:id`, `/offers/user/:id`, `/reviews/user/:id`, saved searches, devices |
| `/checkout` | `ProtectedRoute requireAuth` | `StripeCheckoutForm` | Next `/api/payments/create-intent`, then Stripe |
| `/admin/moderation` | `ProtectedRoute requireAuth` (+ `isAdmin` check in UI) | `AdminModeration` | Express `/reports`, `/reports/:id/action` |
| `/login` | `ProtectedRoute requireAuth={false}` | `ProofOfWorkCaptcha` | Next `/api/security/captcha`, `/api/auth/login` |
| `/signup` | `ProtectedRoute requireAuth={false}` | `ProofOfWorkCaptcha` | Next `/api/security/captcha`, `/api/auth/register` |
| `/forgot-password`, `/reset-password` | `ProtectedRoute requireAuth={false}` | `ProofOfWorkCaptcha` | Next `/api/auth/password-reset` (POST / PATCH) |

Every page is rendered on the client. Pages either start with `'use client'`
or are thin server wrappers around a client component, so there's no
server-side data fetching or React Server Component data flow yet.

## Next.js API routes vs Express routes

Two backends serve JSON. The rule of thumb in the current code: **auth,
CAPTCHA and payments go through Next.js; everything else goes straight to
Express.**

| Concern | Next.js route (`src/app/api`) | Express route (`server/server.js`) |
|---|---|---|
| Login | `POST /api/auth/login` (used by UI) | `POST /users/verify-login` (same checks, not used by UI) |
| Register | `POST /api/auth/register` (used by UI) | `POST /register` |
| Password reset | `POST`/`PATCH /api/auth/password-reset` | - |
| CAPTCHA challenge | `GET /api/security/captcha` | - |
| Payment intent | `POST /api/payments/create-intent` | - |
| Stripe webhook | `POST /api/stripe/webhook` | - |
| Return request | `POST /api/orders/[id]/return-request` | - |
| Products | `GET/POST /api/products`, `GET/PATCH/DELETE /api/products/[id]` (proxy to Express via `BACKEND_URL`) | `/products`, `/products/search`, `/product/:id`, `/newProduct`, `/product/:id/{view,renew,bump}`, ... |
| Users, offers, orders, messages, reviews, reports, notifications | stub routes on an in-memory store (`_utils.js`), not called by UI | the real implementations |
| Uploads | - | `POST /upload` (multer) + static `/uploads/*` |

The Next.js routes that touch the database use `src/lib/mongodb.js`, which
caches one Mongoose connection on `global.mongoose` so hot reloads don't open
a new connection every time.

## Where `AuthContext` and the `api.js` cache sit

```mermaid
flowchart LR
    subgraph browser["Browser"]
      direction TB
      ls[("localStorage<br/>user · recentlyViewed · wishlist")]
      auth["AuthContext<br/>user, login(), logout(), loading"]
      guard["ProtectedRoute"]
      comps["Components<br/>ProductGrid · ProductDetail · SellForm<br/>Messages · Profile · NotificationBell"]
      sidebar["Sidebar"]
      cache["src/lib/api.js<br/>Map cache, 60 s TTL"]
    end

    subgraph next["Next.js :3000"]
      nroutes["/api/auth/* · /api/security/captcha<br/>/api/payments/* · /api/stripe/webhook"]
    end
    express["Express :8000"]
    mongo[("MongoDB")]

    ls <--> auth
    auth --> guard
    auth --> comps
    comps -->|"fetch(NEXT_PUBLIC_BACKEND_URL/...)"| express
    sidebar --> cache -->|"fetchCategories()"| express
    comps -->|"fetch('/api/...')"| nroutes
    nroutes --> mongo
    express --> mongo

    classDef store fill:#E8F5E9,stroke:#2E7D32,color:#1B5E20,stroke-width:2px
    classDef ctx fill:#FFF3E0,stroke:#E65100,color:#BF360C,stroke-width:2px
    classDef ui fill:#E3F2FD,stroke:#1565C0,color:#0D47A1,stroke-width:2px
    classDef ours fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    class ls,mongo store
    class auth,guard,cache ctx
    class comps,sidebar ui
    class nroutes,express ours
    style browser fill:#F5F9FF,stroke:#1565C0,stroke-width:2px
    style next fill:#FFF8F8,stroke:#F07178,stroke-width:2px
```

- **`AuthContext`** is provided once in `layout.js`, so every page and
  component can call `useAuth()`. On mount it reads `localStorage.user`;
  `login(userData)` writes it back, `logout()` removes it. There is no token:
  the stored user object (with `_id`) is what components use to build
  user-specific URLs such as `/notifications/:userId`.
- **`ProtectedRoute`** waits for `loading` to be false and then redirects:
  to `/login` when a page needs a user, or to `/` when a logged-in user opens
  `/login` or `/signup`.
- **`src/lib/api.js`** keeps a module-level `Map` keyed by URL with a 60 s
  TTL, plus `clearCache(pattern)`. It exposes helpers for products,
  categories, users, conversations, notifications, orders, reviews and offers.
  Right now only `Sidebar` (categories) uses it; the other components call
  `fetch` directly with their own `BACKEND_URL` constant. The cache lives in
  browser memory, so it is per tab and cleared on reload.
  `__tests__/lib/api.test.js` covers the cache behaviour.

## Sequence: loading a listing page

What happens when a student clicks a card on the home grid and lands on
`/listing/[id]`. Everything after the page bundle loads is a browser-side
`fetch` to Express; the Next.js server only serves the JS.

```mermaid
sequenceDiagram
    autonumber
    actor S as Student
    participant B as Browser
    participant N as Next.js :3000
    participant PD as ProductDetail (client)
    participant E as Express :8000
    participant M as MongoDB

    S->>B: click ProductCard (Link to /listing/:id)
    B->>N: GET /listing/:id (client-side navigation, RSC payload)
    N-->>B: page.js + ProductDetail chunk
    B->>PD: render with id from useParams()
    Note over PD: AuthContext already hydrated from localStorage

    par product
        PD->>E: GET /product/:id
        E->>M: findById + populate seller, buyer, category
        M-->>E: product
        E-->>PD: 200 product JSON (or 404)
    and view counter
        PD->>E: POST /product/:id/view
        E->>M: $inc views
    end

    PD->>B: localStorage.recentlyViewed (keep newest 12)

    par seller extras
        PD->>E: GET /products/seller/:sellerId?limit=6
    and
        PD->>E: GET /products/related/:id?limit=6
    and
        PD->>E: GET /reviews/user/:sellerId
    end
    E-->>PD: lists, then avg rating computed in the browser

    opt logged in
        PD->>E: GET /user/:userId
        E-->>PD: savedProducts (bookmark state)
    end

    B->>E: GET /uploads/<file> for each image
    E-->>B: image (express.static)
```

Notes:

- None of these requests go through `src/lib/api.js`, so revisiting a listing
  refetches everything. `GET /product/:id` would be the obvious candidate if
  we start using the cache more widely.
- The view counter is bumped on every mount, including refreshes.
- Actions on the page (save, offer, message seller, report, buy now) check
  `user` from `AuthContext` first and `router.push('/login')` if it's null.

The older PlantUML version of this flow is
[`docs/UML/sequence/src/UC-FE-007-view-product-details.puml`](../UML/sequence/src/UC-FE-007-view-product-details.puml);
it shows the fetch going through `/api/products/[id]`, but `ProductDetail.js`
calls Express directly.
