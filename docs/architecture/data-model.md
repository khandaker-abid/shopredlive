# Data Model

Author: Pranav. All MongoDB collections, their fields and references, as
defined by the Mongoose schemas in `server/models/`. The Next.js API routes use
copies of four of them in `src/models/` (`User`, `Product`, `Order`,
`Notification`) with the same fields, against the same database.

Every schema has `timestamps: true` (`createdAt`, `updatedAt`) and an `_id`.
Embedded objects are shown flattened as `parent_field`; arrays of embedded
documents are listed separately as "(embedded)" entities because they have no
collection of their own.

## Entity-relationship diagram

```mermaid
erDiagram
    USER {
        ObjectId _id PK
        string name UK "username"
        string actualName
        string email UK "lowercased"
        string password "bcrypt hash"
        string university "default Stony Brook University"
        string campus
        string phone
        number karma "default 100"
        boolean isAdmin
        boolean isVerifiedStudent
        string moderation_status "active|warned|suspended|banned"
        number moderation_warnings
        date moderation_suspendedUntil
        number failedLoginAttempts
        date lockUntil
        string lastLoginIp
        object lastLoginGeo
        string passwordResetTokenHash
        object mfa "challenge id, code hash, expiry"
        string stripe_accountId
        date stripe_payoutsHeldUntil
        number responseTimeAvgMinutes
        ObjectId_array products FK
        ObjectId_array savedProducts FK
        string profilePic
    }
    KNOWN_DEVICE {
        string fingerprint
        string label
        string userAgent
        string ip
        object geo
        date firstSeenAt
        date lastSeenAt
        boolean trusted
    }
    SAVED_SEARCH {
        string id
        string name
        string query
        ObjectId filters_category FK
        string filters_condition
        number filters_minPrice
        number filters_maxPrice
        string filters_campus
        date lastCheckedAt
    }
    CATEGORY {
        ObjectId _id PK
        string name UK
    }
    PRODUCT {
        ObjectId _id PK
        string name "max 100"
        string description "max 2000"
        number price "min 0"
        string currency "default USD"
        ObjectId seller FK
        ObjectId buyer FK
        string_array images "/uploads/... paths"
        ObjectId category FK
        string condition "new|like_new|good|fair|poor"
        string_array tags
        string location_campus
        string location_area
        string status "active|reserved|sold|removed|draft|expired"
        string moderation_status "clean|flagged|removed"
        ObjectId moderation_removedBy FK
        boolean negotiable
        boolean allowsMeetup
        boolean allowsShipping
        number views
        date expiresAt
        date bumpedAt
    }
    CONVERSATION {
        ObjectId _id PK
        ObjectId_array participants FK
        ObjectId product FK
        date lastMessageAt
        string lastMessage
    }
    MESSAGE {
        ObjectId _id PK
        ObjectId conversation FK
        ObjectId sender FK
        string body "max 5000"
        buffer_array attachments
        ObjectId_array readBy FK
    }
    OFFER {
        ObjectId _id PK
        ObjectId product FK
        ObjectId buyer FK
        ObjectId seller FK
        number amount
        string currency
        string status "pending|accepted|declined|withdrawn|expired"
        string message
        date expiresAt
        ObjectId lastActor FK
    }
    OFFER_HISTORY {
        ObjectId actor FK
        number amount
        string message
        string type "offer|counter"
        date createdAt
    }
    ORDER {
        ObjectId _id PK
        ObjectId product FK
        ObjectId buyer FK
        ObjectId seller FK
        string status "pending_payment ... refunded (10 values)"
        number price
        string currency
        object shippingAddress
        string buyerIp
        object buyerGeo
        string_array fraudFlags
        number riskScore
        string payment_stripePaymentIntentId
        string payment_stripeTransferId
        number payment_applicationFeeAmount
        boolean payoutHold_active
        boolean dispute_active
        string dispute_status "open|under_review|resolved"
        object shipping "carrier, tracking, status"
        object meetup "time, campus, safeZoneId, handoffCodeHash"
        object contactExchange
    }
    DISPUTE_EVIDENCE {
        string url
        string note
        ObjectId uploadedBy FK
        date uploadedAt
    }
    REVIEW {
        ObjectId _id PK
        ObjectId reviewer FK
        ObjectId reviewee FK
        ObjectId order FK
        number rating "1-5"
        string comment
    }
    REPORT {
        ObjectId _id PK
        ObjectId reporter FK
        ObjectId targetUser FK
        ObjectId targetProduct FK
        string reason
        string details
        string status "open|reviewing|resolved|dismissed"
    }
    REPORT_ENTRY {
        string kind "moderatorNotes or actions"
        string action
        string note
        string createdBy
        object metadata
    }
    NOTIFICATION {
        ObjectId _id PK
        ObjectId recipient FK
        string type "message|offer|order|system"
        string title
        string body
        object data
        date readAt
    }

    USER ||--o{ KNOWN_DEVICE : "knownDevices (embedded)"
    USER ||--o{ SAVED_SEARCH : "savedSearches (embedded)"
    USER ||--o{ PRODUCT : "sells (seller)"
    USER |o--o{ PRODUCT : "bought (buyer)"
    USER }o--o{ PRODUCT : "savedProducts"
    CATEGORY |o--o{ PRODUCT : "category"
    CATEGORY |o--o{ SAVED_SEARCH : "filters.category"
    USER }|--o{ CONVERSATION : "participants"
    PRODUCT |o--o{ CONVERSATION : "about"
    CONVERSATION ||--o{ MESSAGE : "conversation"
    USER ||--o{ MESSAGE : "sender"
    PRODUCT ||--o{ OFFER : "product"
    USER ||--o{ OFFER : "buyer / seller"
    OFFER ||--o{ OFFER_HISTORY : "history (embedded)"
    PRODUCT ||--o{ ORDER : "product"
    USER ||--o{ ORDER : "buyer / seller"
    ORDER ||--o{ DISPUTE_EVIDENCE : "dispute.evidence (embedded)"
    ORDER |o--o{ REVIEW : "order"
    USER ||--o{ REVIEW : "reviewer / reviewee"
    USER ||--o{ REPORT : "reporter"
    USER |o--o{ REPORT : "targetUser"
    PRODUCT |o--o{ REPORT : "targetProduct"
    REPORT ||--o{ REPORT_ENTRY : "moderatorNotes / actions (embedded)"
    USER ||--o{ NOTIFICATION : "recipient"

    classDef user fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    classDef catalog fill:#E8F5E9,stroke:#2E7D32,color:#1B5E20,stroke-width:2px
    classDef trade fill:#FFF3E0,stroke:#E65100,color:#BF360C,stroke-width:2px
    classDef social fill:#E3F2FD,stroke:#1565C0,color:#0D47A1,stroke-width:2px
    classDef embedded fill:#F5F7F8,stroke:#90A4AE,color:#37474F,stroke-dasharray:4 3
    class USER user
    class PRODUCT,CATEGORY catalog
    class OFFER,ORDER trade
    class CONVERSATION,MESSAGE,REVIEW,REPORT,NOTIFICATION social
    class KNOWN_DEVICE,SAVED_SEARCH,OFFER_HISTORY,DISPUTE_EVIDENCE,REPORT_ENTRY embedded
```

Colors: red = users/identity, green = catalog, amber = money (offers,
orders), blue = social and moderation, grey dashed = embedded arrays.

## Collections at a glance

| Model (file) | Collection | Main references | Notes |
|---|---|---|---|
| `User` (`users.js`) | `users` | `products[]`, `savedProducts[]` -> Product | Holds all security state (lockout, devices, MFA, payout hold). Biggest document. |
| `Category` (`category.js`) | `categories` | - | Seeded by `server/seed_categories.js` |
| `Product` (`products.js`) | `products` | `seller`, `buyer` -> User; `category` -> Category | `images` are `/uploads/<file>` paths served by Express |
| `Conversation` (`conversation.js`) | `conversations` | `participants[]` -> User; `product` -> Product | `lastMessage` denormalized for the inbox list |
| `Message` (`message.js`) | `messages` | `conversation`, `sender`, `readBy[]` | `attachments` are stored as `Buffer`s in the document |
| `Offer` (`offer.js`) | `offers` | `product`, `buyer`, `seller`, `lastActor` | Counter-offers append to `history[]` |
| `Order` (`order.js`) | `orders` | `product`, `buyer`, `seller` | Payment, payout hold, dispute, shipping, meetup and contact exchange are all embedded |
| `Review` (`review.js`) | `reviews` | `reviewer`, `reviewee` -> User; `order` -> Order | One review per reviewer per order (checked in `POST /reviews`, not by an index) |
| `Report` (`report.js`) | `reports` | `reporter`, `targetUser`, `targetProduct` | Moderation log in `moderatorNotes[]` and `actions[]` |
| `Notification` (`notification.js`) | `notifications` | `recipient` -> User | Also used to deliver MFA codes and fraud alerts |

Lifecycle enums worth knowing:

- `Product.status`: `active` -> `reserved` -> `sold`, or `expired` (set by
  `expireListings()` on `GET /products` when `expiresAt` passes), `removed`,
  `draft`.
- `Order.status`: `pending_payment`, `pending_shipment`, `shipped`,
  `delivered`, `pending_meetup`, `under_review`, `completed`, `cancelled`,
  `disputed`, `refunded`. See `docs/UML/sequence/src/UC-DB-004-order-lifecycle.puml`.
- `Offer.status`: `pending`, `accepted`, `declined`, `withdrawn`, `expired`.
  See `UC-DB-007-offer-workflow.puml`.

## Indexes

What exists today is only what Mongoose creates from the schemas:

| Collection | Index | Source |
|---|---|---|
| all | `_id` | MongoDB default |
| `users` | `name` unique, `email` unique | `unique: true` in `users.js` |
| `categories` | `name` unique | `unique: true` in `category.js` |

There are no secondary indexes, so every other query is a collection scan.
That's fine at seed-data size, but these are the hot query shapes from
`server/server.js` and the Next.js routes, and the index each would want:

| Query (where) | Filter / sort | Index it would use |
|---|---|---|
| Home grid, `GET /products` | `status`, `expiresAt`; sort `bumpedAt`, `createdAt` | `products { status: 1, bumpedAt: -1, createdAt: -1 }` |
| Search, `GET /products/search` | `status`, `category`, `price` range, `location.campus`; `q` is a case-insensitive `$regex` on `name`/`description`/`tags` | `products { status: 1, category: 1, price: 1 }`. The regex part can't use an index; a text index would mean switching `q` to `$text` |
| Seller page, `GET /products/seller/:id` | `seller`, `status` | `products { seller: 1, status: 1 }` |
| Expiry sweep, `expireListings()` | `status: 'active'`, `expiresAt <= now` | `products { status: 1, expiresAt: 1 }` |
| Inbox, `GET /conversations/:userId` | `participants` contains user; sort `lastMessageAt` | `conversations { participants: 1, lastMessageAt: -1 }` |
| Thread, `GET /conversation/:id/messages` | `conversation`, optional `createdAt < before`; limit 50 | `messages { conversation: 1, createdAt: -1 }` |
| Offers, `GET /offers/user/:id` | `$or` of `buyer` / `seller`; sort `createdAt`; also an expiry `updateMany` on `status`, `expiresAt` | `offers { buyer: 1, createdAt: -1 }`, `offers { seller: 1, createdAt: -1 }`, `offers { status: 1, expiresAt: 1 }` |
| Orders, `GET /orders/user/:id` and velocity check | `$or` of `buyer` / `seller`, sort `createdAt`; velocity uses `buyer`, `currency`, `createdAt >= since` | `orders { buyer: 1, createdAt: -1 }`, `orders { seller: 1, createdAt: -1 }` |
| Notifications, `GET /notifications/:userId` | `recipient`; sort `createdAt` | `notifications { recipient: 1, createdAt: -1 }` |
| Reviews, `GET /reviews/user/:id` | `reviewee` | `reviews { reviewee: 1 }`, and unique `{ reviewer: 1, order: 1 }` |
| Wishlist cleanup | `users.savedProducts` contains product | `users { savedProducts: 1 }` (multikey) |

These are proposals; none are in the schemas yet.

## Proposed: SQL mapping

> **Proposed.** Nothing here is implemented. The team discussed whether a
> relational database (PostgreSQL) would suit ShopRedLive better than MongoDB,
> since most of the data is already relational: every collection except
> `categories` is mostly foreign keys to `users` and `products`. This section
> records how the core entities would map so we can compare honestly.

### Mapping rules

| Mongo pattern | Relational equivalent |
|---|---|
| `_id: ObjectId` | `id BIGINT GENERATED ALWAYS AS IDENTITY` (or `UUID`) |
| `ref: 'X'` field | `x_id` foreign key with `ON DELETE` rule |
| Array of refs (`savedProducts`, `participants`, `readBy`) | Join table with composite primary key |
| Array of scalars (`images`, `tags`, `fraudFlags`) | Child table (`product_images`), or a Postgres `TEXT[]` where order/search doesn't matter |
| Embedded single object (`location`, `payment`, `payoutHold`) | Prefixed columns on the parent row |
| Embedded array of objects (`knownDevices`, `history`, `evidence`) | Child table with a FK to the parent |
| `enum` | `CHECK (status IN (...))` or a Postgres `ENUM` type |
| Free-form `Object` (`Notification.data`, `Report.actions.metadata`) | `JSONB` |
| `timestamps: true` | `created_at`, `updated_at TIMESTAMPTZ` |

### Core tables

```mermaid
erDiagram
    users {
        bigint id PK
        text username UK
        text email UK
        text password_hash
        text actual_name
        text campus
        int karma
        bool is_admin
        bool is_verified_student
        text moderation_status
        int failed_login_attempts
        timestamptz lock_until
        text stripe_account_id
        timestamptz payouts_held_until
    }
    user_devices {
        bigint user_id FK
        text fingerprint
        text user_agent
        inet ip
        bool trusted
        timestamptz last_seen_at
    }
    categories {
        bigint id PK
        text name UK
    }
    products {
        bigint id PK
        bigint seller_id FK
        bigint buyer_id FK
        bigint category_id FK
        text name
        text description
        numeric price
        text condition
        text status
        text location_campus
        bool negotiable
        int views
        timestamptz expires_at
        timestamptz bumped_at
    }
    product_images {
        bigint product_id FK
        int position
        text path
    }
    saved_products {
        bigint user_id FK
        bigint product_id FK
    }
    conversations {
        bigint id PK
        bigint product_id FK
        timestamptz last_message_at
    }
    conversation_participants {
        bigint conversation_id FK
        bigint user_id FK
    }
    messages {
        bigint id PK
        bigint conversation_id FK
        bigint sender_id FK
        text body
    }
    offers {
        bigint id PK
        bigint product_id FK
        bigint buyer_id FK
        bigint seller_id FK
        numeric amount
        text status
        timestamptz expires_at
    }
    offer_events {
        bigint offer_id FK
        bigint actor_id FK
        numeric amount
        text type
    }
    orders {
        bigint id PK
        bigint product_id FK
        bigint buyer_id FK
        bigint seller_id FK
        numeric price
        text status
        text stripe_payment_intent_id
        bool payout_hold_active
        bool dispute_active
        text_array fraud_flags
        int risk_score
    }
    reviews {
        bigint id PK
        bigint order_id FK
        bigint reviewer_id FK
        bigint reviewee_id FK
        smallint rating
    }
    notifications {
        bigint id PK
        bigint recipient_id FK
        text type
        text title
        jsonb data
        timestamptz read_at
    }

    users ||--o{ user_devices : has
    users ||--o{ products : sells
    categories |o--o{ products : groups
    products ||--o{ product_images : has
    users ||--o{ saved_products : saves
    products ||--o{ saved_products : "saved in"
    products |o--o{ conversations : about
    conversations ||--|{ conversation_participants : has
    users ||--o{ conversation_participants : joins
    conversations ||--o{ messages : contains
    products ||--o{ offers : receives
    offers ||--o{ offer_events : history
    products ||--o{ orders : "sold via"
    users ||--o{ orders : "buys / sells"
    orders |o--o{ reviews : reviewed
    users ||--o{ notifications : receives

    classDef ident fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    classDef catalog fill:#E8F5E9,stroke:#2E7D32,color:#1B5E20,stroke-width:2px
    classDef money fill:#FFF3E0,stroke:#E65100,color:#BF360C,stroke-width:2px
    classDef social fill:#E3F2FD,stroke:#1565C0,color:#0D47A1,stroke-width:2px
    classDef join fill:#F5F7F8,stroke:#90A4AE,color:#37474F,stroke-dasharray:4 3
    class users,user_devices ident
    class products,categories,product_images catalog
    class offers,offer_events,orders money
    class conversations,messages,reviews,notifications social
    class saved_products,conversation_participants join
```

Not shown, but mapped the same way: `saved_searches` (child of `users`),
`message_reads` (join `messages` x `users`), `order_shipping`,
`order_meetups`, `order_contact_exchange` and `dispute_evidence` (1:1 / 1:N
children of `orders`, split out because most orders use only one of
shipping or meetup), `reports` + `report_entries`.

Example DDL for the two busiest tables:

```sql
CREATE TABLE products (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  seller_id       BIGINT NOT NULL REFERENCES users(id),
  buyer_id        BIGINT REFERENCES users(id),
  category_id     BIGINT REFERENCES categories(id),
  name            VARCHAR(100)  NOT NULL,
  description     VARCHAR(2000) NOT NULL,
  price           NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  currency        CHAR(3) NOT NULL DEFAULT 'USD',
  condition       TEXT NOT NULL DEFAULT 'good'
                  CHECK (condition IN ('new','like_new','good','fair','poor')),
  status          TEXT NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active','reserved','sold','removed','draft','expired')),
  location_campus TEXT,
  location_area   TEXT,
  negotiable      BOOLEAN NOT NULL DEFAULT TRUE,
  allows_meetup   BOOLEAN NOT NULL DEFAULT TRUE,
  allows_shipping BOOLEAN NOT NULL DEFAULT FALSE,
  views           INTEGER NOT NULL DEFAULT 0,
  expires_at      TIMESTAMPTZ,
  bumped_at       TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX products_feed ON products (status, bumped_at DESC, created_at DESC);
CREATE INDEX products_seller ON products (seller_id, status);

CREATE TABLE orders (
  id                       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id               BIGINT NOT NULL REFERENCES products(id),
  buyer_id                 BIGINT NOT NULL REFERENCES users(id),
  seller_id                BIGINT NOT NULL REFERENCES users(id),
  status                   TEXT NOT NULL DEFAULT 'pending_payment',
  price                    NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  currency                 CHAR(3) NOT NULL DEFAULT 'USD',
  buyer_ip                 INET,
  buyer_geo                JSONB,
  fraud_flags              TEXT[] NOT NULL DEFAULT '{}',
  risk_score               INTEGER NOT NULL DEFAULT 0,
  stripe_payment_intent_id TEXT UNIQUE,
  payout_hold_active       BOOLEAN NOT NULL DEFAULT FALSE,
  payout_hold_until        TIMESTAMPTZ,
  dispute_active           BOOLEAN NOT NULL DEFAULT FALSE,
  dispute_status           TEXT,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX orders_buyer ON orders (buyer_id, created_at DESC);
CREATE INDEX orders_seller ON orders (seller_id, created_at DESC);
```

### Trade-offs we noted

| | MongoDB (today) | PostgreSQL (proposed) |
|---|---|---|
| Fit for the data | Works, but most reads are `populate()` chains, i.e. joins done in Node | Joins, FKs and `ON DELETE` handled by the database |
| Integrity | `ref`s aren't enforced; a deleted user leaves dangling `seller` ids | Foreign keys and `CHECK` constraints enforced |
| Money flows | Order + payout hold + product status are separate writes | One transaction around "create order + reserve product" |
| Schema changes | Free; old docs just lack the field | Need migrations (e.g. Prisma, Knex) |
| Code change | None | Every route in `server/server.js` and the Next.js routes that use Mongoose |
| Ops | `mongo:7` image, already planned for the cluster | `postgres` image; same PVC pattern |

Our current lean: stay on MongoDB for this semester (the deployment work
doesn't depend on it), add the indexes above, and revisit SQL if we hit
integrity problems with orders/payouts.
