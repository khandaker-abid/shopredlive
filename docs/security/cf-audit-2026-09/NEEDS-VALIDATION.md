# NEEDS-VALIDATION (prioritized leads, no severity)

## Unescaped user regex in product search and stored saved searches runs in MongoDB without a length or time bound
`shopredlive:express:product-search-unescaped-regex`

buildProductSearchQuery puts raw q into $regex on name and description and into new RegExp(q,'i') inside $in on tags, and puts raw campus into $regex. GET /products/search accepts these from any caller. Any caller can also store a pattern as a saved search on any user (no auth) and replay it via POST .../run. Product name and description (up to 2000 chars) are also attacker-writable without auth, so the attacker controls both pattern and subject across many documents. No maxTimeMS or pattern length cap is set. Node only compiles the RegExp, and matching happens in mongod (PCRE2 since MongoDB 6.1). Whether a backtracking pattern produces meaningful per-document CPU, or is cut off by a PCRE2 match limit, is not source-visible.

**Claimed root cause:** Search text is used as a regular expression instead of being escaped (server.js:117-119, 126), with no length cap and no query time bound (no maxTimeMS at 1691-1699 or 903-906).

**Trace:**

1. `entrypoint` server/server.js:1679 (GET /products/search): req.query (q, campus) is passed whole to buildProductSearchQuery at 1684.
2. `propagation` server/server.js:117 (buildProductSearchQuery): Raw q goes into $regex on name (117) and description (118) and into new RegExp(q,'i') in $in on tags (119). Raw campus goes into $regex at 126.
3. `propagation` server/server.js:877 (POST /user/:id/saved-searches/:searchId/run): The stored savedSearch.query (settable by any caller via POST /user/:id/saved-searches at 824/836) is replayed through buildProductSearchQuery at 898.
4. `sink` server/server.js:1691 (GET /products/search): ProductModel.find(query) and countDocuments(query) run in parallel in mongod with no maxTimeMS.

**Evidence:**

- server/server.js:119: new RegExp(q,'i') is only compiled in Node (q='(' gives a 500). It is serialized as a BSON regex and matched in mongod.
- server/models/products.js:9: Description maxLength 2000 bounds subject length per document. Name (100) is also attacker-writable.
- server/models/users.js:72: savedSearches.query has no maxlength.

**Exact blockers:**

- MongoDB matches with PCRE2 (6.1+, per the MongoDB manual). Whether mongod applies a PCRE2 match or backtracking limit, and the per-document CPU for nested-quantifier patterns against 2000-character attacker-written subjects, cannot be observed from source, and running mongod is prohibited here.
- The deployed Atlas tier, server version, any operation timeouts, and the active product count (which multiplies per-document cost) are outside the repository.

**Bounded local plan:** On an owner-run disposable mongod of the deployed major version, insert one product whose description is 'a' repeated N times followed by '!', and time db.products.find({description:{$regex:'(a+)+$',$options:'i'}}).maxTimeMS(2000) for N = 10, 20, 30. Record whether time grows superlinearly or the query errors on a match limit. Stop at the first observable growth.

**Owner-observed deployment check (no audit traffic to the deployment):** The owner reports the Atlas MongoDB version, the cluster tier, and whether a default maxTimeMS or query timeout is configured. No load testing.

## Unauthenticated POST /upload writes up to 50 MiB per request to the API host's disk with no quota, rate limit or cleanup
`shopredlive:express:unauthenticated-upload-no-quota`

POST /upload needs no identity and has no rate limit. Each request can store 10 files of up to 5 MiB in a single shared directory (../uploads). The server never deletes uploads, including ones never attached to a listing. The retained resource is persistent and large compared with requester effort (about 20 requests per GiB), and a full volume affects every user of the API host (failed uploads and any co-located writes). Whether this reaches a meaningful shared limit depends on the deployed volume size, whether the filesystem is ephemeral, and any ingress body or rate limits, none of which are in the repository.

**Claimed root cause:** No authentication, per-caller quota, aggregate cap or orphan cleanup on the upload path (server.js:38-61, 741-748). multer limits only per-file size and the array count.

**Trace:**

1. `entrypoint` server/server.js:741 (POST /upload): upload.array('images', 10) with no identity check or rate limit.
2. `propagation` server/server.js:53 (multer config): limits: { fileSize: 5 MiB } only. The cap is 10 files per request, with no per-caller or aggregate quota.
3. `sink` server/server.js:44 (multer.diskStorage): Files are persisted to uploadsDir with unique names. server.js contains no unlink or rm of uploads.

**Evidence:**

- server/server.js:38: uploadsDir is one shared local directory outside the server folder.
- server/server.js:71: The uploads are served statically, so stored files persist and are reachable for as long as the volume persists.

**Exact blockers:**

- The Railway service's disk or volume size, whether /uploads persists across deploys or restarts, and any ingress request-body or rate limits in front of POST /upload are not in source. Disk-fill testing is prohibited.

**Bounded local plan:** Source-only: confirmed there is no authentication, quota or deletion path. Do not perform any fill test locally beyond a single small upload.

**Owner-observed deployment check (no audit traffic to the deployment):** The owner checks the Railway service volume configuration and size, whether the uploads directory survives redeploys, whether other writers (logs, temp) share that volume, and any proxy body-size or rate limits on POST /upload. No fill test.

## Payment destination taken from a freely writable seller.stripe.accountId
`shopredlive:next:create-intent-unverified-payout-destination`

create-intent sets transfer_data.destination and on_behalf_of to product.seller.stripe.accountId. The only source-visible writer of that field is Express PATCH /user/:id, which applies $set: req.body without authentication; v-pay reproduced locally that an anonymous PATCH rewrites a dummy seller's stripe.accountId and that the next create-intent for that seller's listing builds a PaymentIntent payload with destination = the attacker-chosen value. Whether Stripe accepts the substituted destination (it must be a connected account of this platform) and whether an attacker can obtain such an account is not observable locally.

**Claimed root cause:** Payout destination is read from mutable user-profile data with no binding to a platform-verified Connect onboarding (no accountLinks/accounts.create flow exists in source), so whoever can write user documents controls where buyer payments are transferred.

**Trace:**

1. `entrypoint` server/server.js:796 (PATCH /user/:id): Unauthenticated $set: req.body can set stripe.accountId on any user (only password, isAdmin, moderation keys are deleted at 799-801).
2. `propagation` src/app/api/payments/create-intent/route.js:26 (POST create-intent): Seller populated including the 'stripe' field.
3. `propagation` src/app/api/payments/create-intent/route.js:94 (POST create-intent): sellerStripeAccountId = product.seller.stripe.accountId with no verification.
4. `sink` src/lib/stripe.js:53 (createManagedPaymentIntent): transfer_data.destination and on_behalf_of (line 55) set to that value, then stripe.paymentIntents.create (line 70).

**Evidence:**

- server/server.js:799: PATCH /user/:id strips only password, isAdmin, moderation before $set (line 804).
- src/lib/stripe.js:52: Any truthy accountId becomes the transfer destination.
- src/models/User.js:62: stripe.accountId is a plain trimmed String with no provenance; server/models/users.js:63 likewise.

**Exact blockers:**

- Stripe SDK is unavailable in the sandbox and no network is permitted: whether stripe.paymentIntents.create accepts a transfer_data.destination/on_behalf_of that is a different connected account of this platform cannot be observed locally.
- Whether an attacker can obtain a connected account under this platform's Stripe Connect configuration (no onboarding flow in source) is a Stripe-dashboard/deployment fact outside source.

**Bounded local plan:** Done: tools/run-sandboxed.sh v-pay node --import tools/harness/register.mjs vpay.mjs payout shows the source-level redirection (anonymous PATCH writes stripe.accountId; create-intent payload destination equals the attacker value). Harness limits: in-memory mongoose fake (no schema validation; the $set shape is schema-valid for server/models/users.js), express middleware no-ops, Stripe mock branch only.

**Owner-observed deployment check (no audit traffic to the deployment):** Owner, in Stripe test mode with two test connected accounts A and B under the platform: set seller A's stripe.accountId to B via PATCH /user/:id on a staging deployment, create a PaymentIntent for A's listing, and observe whether Stripe accepts transfer_data.destination=B and on_behalf_of=B; also review in the Stripe dashboard how connected accounts are created (whether a non-seller can self-onboard to obtain a connected account id). Non-destructive: test mode only, no live funds.

## Committed seed data defines two admin accounts with public plaintext passwords; the seed script writes them to whatever MONGODB_URI points at
`shopredlive:repository:seed-admin-default-credentials`

test_data/test_data.json and test_data/test_users.json commit 20 user records with plaintext passwords; two have isAdmin:true. docs/CONTRIBUTING.md points readers to these credentials. test_data/import_test_data.js connects to process.env.MONGODB_URI without checking that the host is local, deletes all users, products and categories, and inserts the seed users with bcrypt hashes of the committed passwords and their isAdmin flag. Next auth (src/lib/mongodb.js) uses the same variable, and docs/DEPLOYMENT.md tells operators to set it to the Atlas cluster. If the script was ever run against the deployed database, anyone who can read the repository can log in as an admin through Next /api/auth/login. The risk-based MFA step does not stop this: the code is delivered as a Notification, which a separate finding shows is readable anonymously. A seeded admin unlocks the admin moderation UI. Today Express admin authorization already trusts a body actorId (server/server.js:1512), so the extra impact over that shared missing-authentication root cause is small; it becomes a direct admin takeover once caller authentication is added. Password values are not reproduced here.

**Claimed root cause:** Seed credentials, including admin accounts, are committed in plaintext, and the seed script has no guard against non-local targets: it honours MONGODB_URI without refusing remote or production hosts, and it does not force isAdmin:false or generate random passwords.

**Trace:**

1. `entrypoint` src/app/api/auth/login/route.js:38 (POST /api/auth/login): Anonymous login; the email and password come from the body (lines 45-46). An attacker submits a committed seed admin email and password.
2. `propagation` src/app/api/auth/login/route.js:69 (POST /api/auth/login): validatePassword uses bcrypt.compare against the stored hash, which import_test_data.js:60 derived from the committed plaintext.
3. `sink` src/app/api/auth/login/route.js:145 (POST /api/auth/login): Returns the userId and sanitizeUser(user), including isAdmin:true; the client stores this as identity and shows admin moderation (src/components/AdminModeration.js:119, Header.js:113).

**Evidence:**

- test_data/import_test_data.js:12: The connection target is process.env.MONGODB_URI with a loopback fallback; there is no check that the host is local.
- test_data/import_test_data.js:32: UserModel.deleteMany({}) wipes all existing users before seeding (products and categories at lines 31 and 33).
- test_data/import_test_data.js:60: The committed plaintext seed password is bcrypt-hashed, so it becomes a working login.
- test_data/import_test_data.js:71: isAdmin is copied from the seed record.
- test_data/test_data.json:13: The first seed user (user_001) has isAdmin true; its plaintext password field is at line 7 (value not reproduced).
- test_data/test_data.json:27: The second seed user (user_002) has isAdmin true; its plaintext password field is at line 21 (value not reproduced).
- test_data/test_users.json:12: The same admin account appears again in test_users.json (password at line 6; the second admin is at lines 20 and 26).
- docs/CONTRIBUTING.md:52: The docs direct readers to test_data/test_users.json for test-user credentials.
- docs/DEPLOYMENT.md:25: Operators are told to set MONGODB_URI to the Atlas connection string.
- src/lib/mongodb.js:3: Next auth connects through the same MONGODB_URI variable as the seed script. Express hard-codes its URI at server/server.js:82, so Express /users/verify-login reaches seeded accounts only if that URI points at the same database.
- server/server.js:1512: Admin authority comes from an isAdmin lookup on a user record, so a seeded admin record carries admin rights. That lookup uses a body actorId, which a separate finding covers.

**Exact blockers:**

- Whether import_test_data.js was ever run with the deployed (Atlas) MONGODB_URI, that is, whether the seeded admin emails exist in production with hashes of the committed passwords, is a deployment fact that source cannot show.
- Whether the repository, and therefore test_data/, is publicly readable cannot be determined from source.

**Bounded local plan:** Nothing further locally: source confirms the script honours MONGODB_URI, wipes users, hashes the committed passwords and copies isAdmin; no npm script or startup hook runs it automatically. Running it under the stub harness would only re-show the operator action and adds no evidence about production.

**Owner-observed deployment check (no audit traffic to the deployment):** The owner exports, read-only, the user documents in the production database whose emails match the 20 seed records (especially the two isAdmin:true records). Offline, run bcrypt.compare of each exported hash against the corresponding committed seed password. Do not log in to the live site and do not modify any record. Any match confirms the finding; rotate or delete those accounts and add a non-local-host guard plus isAdmin:false and random passwords to the seed script.
