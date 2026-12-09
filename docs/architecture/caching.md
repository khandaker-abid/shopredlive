# Caching

Author: Josh. Every place ShopRedLive caches something today, what each
layer actually holds, and a **Proposed** Redis layer for sessions, rate
limits and hot listing queries.

Related: [`web-platform.md`](web-platform.md) (where `api.js` and
`AuthContext` sit), [`security-platform.md`](security-platform.md) (Redis for
security state), [`data-model.md`](data-model.md) (indexes, which matter more
than caching at our size).

## Current layers

![Caching layers: browser api.js cache, localStorage and HTTP cache, uncached Next.js route handlers and Express, and the proposed Redis cache-aside layer in front of MongoDB](img/caching.png)

Source: [`diagrams/caching.py`](diagrams/caching.py).

```mermaid
flowchart LR
    subgraph browser["Browser"]
      direction TB
      httpc[("HTTP cache<br/>/_next/static (immutable)<br/>/uploads/* (ETag revalidate)")]
      mem["src/lib/api.js<br/>Map, 60 s TTL, per tab"]
      ls[("localStorage<br/>user · recentlyViewed · wishlist")]
    end

    subgraph next["Next.js :3000"]
      direction TB
      static["Build output<br/>JS/CSS chunks"]
      rh["Route Handlers<br/>dynamic, not cached"]
      conn["global.mongoose<br/>connection reuse"]
    end

    subgraph exp["Express :8000"]
      direction TB
      json["JSON routes<br/>weak ETag, no Cache-Control"]
      st["express.static /uploads<br/>ETag + Last-Modified"]
    end

    mongo[("MongoDB<br/>WiredTiger cache")]

    httpc <--> static
    httpc <--> st
    mem -->|"miss"| json
    rh --> conn --> mongo
    json --> mongo

    classDef cache fill:#FFF3E0,stroke:#E65100,color:#BF360C,stroke-width:2px
    classDef ours fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    classDef data fill:#E8F5E9,stroke:#2E7D32,color:#1B5E20,stroke-width:2px
    class httpc,mem,ls,conn cache
    class static,rh,json,st ours
    class mongo data
    style browser fill:#F5F9FF,stroke:#1565C0,stroke-width:2px
    style next fill:#FFF8F8,stroke:#F07178,stroke-width:2px
    style exp fill:#FFF8F8,stroke:#B71C1C,stroke-width:2px
```

| Layer | Where | What it caches | Lifetime | Invalidation |
|---|---|---|---|---|
| `api.js` cache | browser memory (`src/lib/api.js`) | JSON responses keyed by full URL | 60 s, per tab, lost on reload | `clearCache(pattern)`; nothing calls it yet |
| `localStorage` | browser | logged-in user object (`AuthContext`), `recentlyViewed` (12 items), wishlist ids (`wishlist_<userId>`) | until logout / cleared | `logout()` removes `user` |
| Browser HTTP cache | browser | Next.js build assets, product images from `/uploads` | build assets: long-lived (hashed file names); images: revalidated with `ETag` (`express.static` default `max-age=0`) | new build = new file names; changed image = new file name |
| Next.js server | Next.js | nothing data-wise: all pages render on the client, and Route Handlers (`GET` included) are dynamic by default in Next 15+; `/api/stripe/webhook` is also `force-dynamic` | - | - |
| Mongoose connection | Next.js (`src/lib/mongodb.js`) | the open connection on `global.mongoose` | process lifetime | - |
| MongoDB | database | working set in the WiredTiger cache | managed by Mongo | - |

Things worth knowing:

- **`api.js` is barely used.** Only `Sidebar` (categories) goes through
  `cachedFetch`; `ProductGrid`, `ProductDetail`, `Profile`, `Messages`, etc.
  call `fetch` directly, so most traffic isn't cached in the browser at all.
- **Express JSON has no `Cache-Control`.** Express adds a weak `ETag` to
  `res.json()` responses, so repeat requests can get a `304`, but the server
  still runs the full query to compute it.
- **`GET /products` writes.** It calls `expireListings()` (an `updateMany`)
  before every read, so it can't simply be cached as-is.
- **The cached user can go stale.** `AuthContext` keeps whatever
  `/api/auth/login` returned until logout. Profile edits write the updated
  user back with `login(updated)`, but changes made elsewhere (karma,
  moderation status, `isAdmin`) only show up after the next login.

## Proposed: Redis layer

> **Proposed.** One `redis:7` Deployment + ClusterIP Service `redis:6379` in
> the `shopredlive` namespace, the same instance proposed in
> [`security-platform.md`](security-platform.md). Different key prefixes per
> use, no persistence needed (everything can be rebuilt from MongoDB).

| Use | Key | Value | TTL | Invalidated by |
|---|---|---|---|---|
| Sessions | `sess:<random id>` | `{ userId, isAdmin, createdAt }` | 7 days, sliding | logout, password reset, ban/suspend |
| Rate limits | `rl:<name>:<ip>:<hash>` | counter | window | expiry |
| CAPTCHA / MFA challenges | `captcha:<id>`, `mfa:<id>` | challenge | 10 min | `GETDEL` on use |
| Home feed | `products:feed:v<N>:<page>:<limit>:<sort>` | `{ products, total, pages }` | 30 s | bump `products:feed:ver` on any listing write |
| Listing | `product:<id>` | populated product (minus `views`) | 60 s | `DEL` on `PATCH`/`DELETE /product/:id`, renew, bump |
| Categories | `categories` | list | 1 h | `DEL` on `POST /categories` |
| Seller extras | `products:seller:<id>`, `products:related:<id>` | lists | 60 s | expiry only |

```mermaid
flowchart LR
    b(["Browser"])
    fe["Next.js<br/>/api/auth/*"]
    be["Express<br/>GET /products, /product/:id"]
    r[("Redis :6379<br/>sess:* · rl:* · products:* · product:*")]
    m[("MongoDB")]
    job["CronJob / interval<br/>expireListings() every minute"]

    b -->|"cookie sid (httpOnly, Secure)"| fe
    b -->|"cookie sid"| be
    fe -->|"SET sess:* EX 7d"| r
    be -->|"GET sess:*"| r
    be -->|"1. GET product:id"| r
    be -->|"2. miss: findById + populate"| m
    be -->|"3. SET product:id EX 60"| r
    job -->|"updateMany status=expired<br/>INCR products:feed:ver"| m
    job --> r

    classDef user fill:#E3F2FD,stroke:#1565C0,color:#0D47A1,stroke-width:2px
    classDef ours fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    classDef cache fill:#FFF3E0,stroke:#E65100,color:#BF360C,stroke-width:2px
    classDef data fill:#E8F5E9,stroke:#2E7D32,color:#1B5E20,stroke-width:2px
    class b user
    class fe,be,job ours
    class r cache
    class m data
```

### Read path for a listing (cache-aside)

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant E as Express
    participant R as Redis
    participant M as MongoDB

    B->>E: GET /product/:id
    E->>R: GET product:id
    alt hit
        R-->>E: JSON
    else miss
        R-->>E: nil
        E->>M: findById(id).populate(seller, buyer, category)
        M-->>E: product
        E->>R: SET product:id JSON EX 60
    end
    E-->>B: 200 product
    B->>E: POST /product/:id/view
    E->>M: $inc views (not cached, stays exact in Mongo)
```

### Write path

On `POST /newProduct`, `PATCH /product/:id`, `DELETE /product/:id`,
`/product/:id/renew` and `/product/:id/bump`: write to MongoDB first, then
`DEL product:<id>` and `INCR products:feed:ver`. Old feed keys aren't
deleted; they just stop being read and expire after 30 s.

### Sessions

Today the browser holds the whole user object in `localStorage` and sends the
user id in URLs. A Redis-backed session would be the first step to
server-side identity:

1. `/api/auth/login` creates `sess:<id>` and sets an `httpOnly`, `Secure`,
   `SameSite=Lax` cookie.
2. Express reads the cookie (shared parent domain between the site and `api.`
   hosts, CORS with credentials) and loads the session from Redis.
3. `AuthContext` keeps only display data; `logout()` calls an endpoint that
   deletes the session.

This one touches a lot of routes, so it would come after the read caches.

### What we would not cache

Orders, offers, messages, notifications and anything under `/api/payments`
or `/api/auth`: per-user, change often, and correctness matters more than
latency.
