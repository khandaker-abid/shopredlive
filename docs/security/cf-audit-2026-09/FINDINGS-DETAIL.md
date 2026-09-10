# FINDINGS-DETAIL (confirmed medium, high and critical)

## [HIGH] Express conversation and message routes do not check that the caller is a participant: any client can list, read, post as any sender, create, and mark-read other users' conversations
`shopredlive:express:conversation-participant-not-enforced`

GET /conversations/:userId, GET /conversation/:id/messages, POST /conversation/:id/messages, POST /conversations and POST /conversation/:id/read take the acting or target user from the path or body (userId, senderId, participants) and never check that the requester is that user or a participant of the conversation. An unauthenticated client that knows ObjectIds (exposed via /users and /db) can enumerate a victim's conversations and read their private messages. It can also post messages attributed to the victim, which are persisted with the forged sender, forwarded with that senderId to SignalHouse, and announced to the counterpart with a 'New Message' notification. It can inject messages into conversations it is not part of, create conversations between arbitrary users (which also creates a SignalHouse private channel for them), and mark messages read on behalf of another user.

**Root cause:** Shared root cause: the Express API has no caller authentication (only cors(), express.json() and static middleware at server.js:69-71; no session or token). For this boundary, the messaging handlers take identity from req.params.userId, req.body.senderId, req.body.participants and req.body.userId, then query or write by conversation id with no participant membership check (server.js:929-930, 944-957, 973-975, 988-994, 1048-1051). SignalHouseService authenticates to the provider with the server's own bearer key while forwarding the caller-asserted senderId (signalhouse.js:47-55) and participants (signalhouse.js:36-44), so the channel identity is never bound to the claimed principal.

**Intended behavior (the invariant):** Each messaging route should take the acting user from an authenticated server-side session and require that user to be a participant of the conversation for reads, sends and mark-read. message.sender and readBy should be set to that authenticated user. Creating a conversation should require the authenticated user to be one of the participants, and only the authenticated sender should be forwarded to SignalHouse.

**Trace:**

1. `entrypoint` server/server.js:986 (POST /conversation/:id/messages): Unauthenticated route. senderId and body come from req.body and the conversation id from the path. There is no caller authentication or participant check.
2. `propagation` server/server.js:989 (POST /conversation/:id/messages): MessageModel is created with sender: senderId and readBy: [senderId] exactly as the client asserted, then saved at line 995.
3. `propagation` server/server.js:1002 (POST /conversation/:id/messages): signalHouse.sendMessage(channelId, senderId, body) forwards the caller-asserted senderId to the provider.
4. `propagation` server/services/signalhouse.js:51 (SignalHouseService.sendMessage): The outbound request body carries the caller-asserted senderId under the server's own Bearer API key (request() at lines 10-22).
5. `sink` server/server.js:1009 (POST /conversation/:id/messages): A 'New Message' notification is created for the other participant with the forged message body. The forged message stays persisted in the victims' conversation.

**Evidence:**

- server/server.js:927: GET /conversations/:userId returns all conversations whose participants include the path userId, with participants and product populated. There is no caller check.
- server/server.js:970: GET /conversation/:id/messages returns up to `limit` messages for any conversation id. There is no participant check.
- server/server.js:942: POST /conversations accepts an arbitrary participants array from the body, persists the conversation and calls signalHouse.createChannel(channelId, participants) at line 957 without requiring the requester to be a participant.
- server/server.js:1046: POST /conversation/:id/read adds the body userId to readBy on every message of any conversation.
- server/server.js:69: Only cors(), express.json() and static middleware are registered (lines 69-71). No authentication middleware runs before these routes.
- server/server.js:220: GET /users (and GET /db at line 152) exposes user ObjectIds, so an attacker can obtain the identifiers these routes need.
- src/components/Messages.js:104: The legitimate client sends senderId: user._id taken from localStorage, which confirms the server relies on client-asserted identity.
- server/services/signalhouse.js:36: createChannel forwards caller-supplied participants as private channel membership under the server's API key.

**Attacker and affected dummy principal:** Unauthenticated client M, not a participant, targets dummy users A and B, who share conversation C.

**Native inputs:**

- `GET /conversations/<A_id>`
- `GET /conversation/<C_id>/messages`
- `POST /conversation/<C_id>/messages {"senderId":"<A_id>","body":"V-FORGED as A by M"}`
- `POST /conversation/<C_id>/messages {"senderId":"<M_id>","body":"V-INJECT by M"}`
- `POST /conversations {"participants":["<A_id>","<B_id>"],"productId":"<P2_id>"}`
- `POST /conversation/<C_id>/read {"userId":"<B_id>"}`

**Bounded instructions (local sandbox only):**

1. Inside the sandbox (tools/run-sandboxed.sh v-msg node v.cjs), load the real server/server.js through the parent stub harness, with globalThis.fetch stubbed to record SignalHouse requests (no network).
2. Create dummy users A, B and M, products P and P2 (seller B), conversation C=[A,B] with one message from A.
3. Send the payload requests through h.invoke with no headers or credential. Print the status codes, returned data, persisted message sender/readBy, notifications and the recorded outbound SignalHouse request bodies.

**Observed output and the invariant it proves:** All requests returned 200 (agents/v-msg/artifacts/check-v-msg.txt). As M: (1) GET /conversations/A listed C with participants [A,B]. (2) GET /conversation/C/messages returned 'V-PRIVATE A->B dummy'. (3) The forged post was stored with sender=A, created a 'New Message' notification to B with the forged text, and produced a SignalHouse request body with senderId=A. (4) M's own message was stored in C even though M is not a participant. (5) POST /conversations created a new [A,B] conversation and a SignalHouse private-channel request with participants [A,B]. (6) Every message in C now has B in readBy. Harness fidelity: in-memory mongoose/express fakes without schema validation or ObjectId casting. The check uses valid dummy ObjectIds and well-formed bodies, and the result depends only on the handlers having no caller binding, so real Mongoose/Express behavior does not change it.

**Conditions and containment:**

- [authentication_level] None required. Any HTTP client that can reach the Express API can do this, and CORS allows all origins.
- [data_state] The attacker needs the victim's user ObjectId and/or a conversation ObjectId. User ids are public via GET /users and GET /db, and conversation ids via GET /conversations/:userId.

**Remediation:** Add authentication middleware that sets req.user from a server-verified session or token. In every messaging route, load the conversation and require its participants to include req.user._id. Ignore body senderId/userId and use req.user._id for sender, readBy and the SignalHouse senderId. On POST /conversations, require req.user._id to be among the participants (with the product seller as the other party), and deduplicate and cap participants.

`server/server.js`:
```js
async function requireParticipant(req, res) {
  const conv = await ConversationModel.findById(req.params.id);
  if (!conv || !conv.participants.some(p => String(p) === String(req.user._id))) { res.status(404).json({ error: 'Not found' }); return null; }
  return conv;
}
app.get('/conversations/me', requireAuth, async (req, res) => { /* find({ participants: req.user._id }) */ });
app.get('/conversation/:id/messages', requireAuth, async (req, res) => { if (!(await requireParticipant(req, res))) return; /* ... */ });
app.post('/conversation/:id/messages', requireAuth, async (req, res) => { const conv = await requireParticipant(req, res); if (!conv) return; const senderId = String(req.user._id); /* use senderId only */ });
app.post('/conversation/:id/read', requireAuth, async (req, res) => { if (!(await requireParticipant(req, res))) return; const userId = req.user._id; /* ... */ });
app.post('/conversations', requireAuth, async (req, res) => { const participants = [...new Set((req.body.participants || []).map(String))]; if (participants.length !== 2 || !participants.includes(String(req.user._id))) return res.status(403).json({ error: 'Forbidden' }); /* ... */ });
// Regression: as user M, GET /conversation/<A-B conv>/messages => 404; POST with senderId=A => stored sender is M or 404.
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [HIGH] Notification routes do not check that the caller is the recipient: any client can read any user's notifications (including MFA codes) and mark them read
`shopredlive:express:notification-recipient-not-enforced`

GET /notifications/:userId returns the latest 50 notifications for the path userId, PATCH /notifications/:id/read updates any notification by id, and POST /notifications/read-all marks all notifications read for a body userId. None of them checks that the requester is the recipient. Notifications carry the login MFA code from Express verify-login (server.js:332-338), so this read path discloses authentication codes. It also discloses private message previews (server.js:1013). Read-all and PATCH let an attacker mark a victim's security notifications read, so the unread badge does not alert the victim. This candidate covers the missing recipient enforcement; the account-takeover chain that uses these codes belongs to h-auth.

**Root cause:** Shared root cause: the Express API has no caller authentication. For this boundary, the notification handlers select records by a client-supplied recipient (req.params.userId at server.js:1349, req.body.userId at 1370-1372) or by notification id alone (1361), with no check that the recipient is the authenticated user.

**Intended behavior (the invariant):** Notification list and read-state routes should use the authenticated user's id as the recipient filter (find({recipient: req.user._id}), updateOne({_id, recipient: req.user._id}), updateMany({recipient: req.user._id})). Authentication secrets should not be stored in a user-readable notification feed at all.

**Trace:**

1. `entrypoint` server/server.js:1347 (GET /notifications/:userId): Unauthenticated route. The recipient is taken from the path :userId.
2. `propagation` server/server.js:1349 (GET /notifications/:userId): NotificationModel.find({ recipient: req.params.userId }) with limit 50 returns full title, body and data.
3. `sink` server/server.js:1353 (GET /notifications/:userId): res.json(notifications) returns the victim's notifications, including the 'Your verification code is <code>' bodies created at server.js:332-338.

**Evidence:**

- server/server.js:332: Express verify-login creates a system notification for the user whose body contains the MFA challenge code, with the challengeId in data.
- server/server.js:1359: PATCH /notifications/:id/read sets readAt on any notification id without a recipient check.
- server/server.js:1368: POST /notifications/read-all marks every unread notification read for the body userId.
- server/server.js:1013: Message notifications carry the first 100 characters of private message bodies, so this route also leaks message content.
- src/components/NotificationBell.js:35: The client puts its own localStorage user._id in the path, so the server trusts client-asserted identity.
- server/server.js:69: No authentication middleware is registered (lines 69-71).

**Attacker and affected dummy principal:** Unauthenticated client targeting dummy users A and B.

**Native inputs:**

- `GET /notifications/<A_id>`
- `PATCH /notifications/<N_id>/read`
- `POST /notifications/read-all {"userId":"<B_id>"}`

**Bounded instructions (local sandbox only):**

1. Inside the sandbox (tools/run-sandboxed.sh v-msg node v.cjs), load the real server/server.js through the stub harness and seed a dummy 'Login verification code' notification (body 'Your verification code is DUMMY111.') for A.
2. Send the payload requests with no headers or credential. Print the returned notifications and the resulting readAt state.

**Observed output and the invariant it proves:** GET /notifications/A returned 200 with A's 'Login verification code' notification (body 'Your verification code is DUMMY111.', data.challengeId) and a message-preview notification. PATCH set readAt on A's MFA notification. read-all with userId=B left B with 0 unread notifications (agents/v-msg/artifacts/check-v-notif.txt). In the same run, the setup step for the leakage check finished a real Express MFA login for A using only the code read from GET /notifications/A (agents/v-msg/artifacts/check-v-leak.txt). Harness fidelity: in-memory mongoose/express fakes without schema validation or ObjectId casting. The result depends only on the handlers having no recipient binding, so real Mongoose/Express behavior does not change it.

**Conditions and containment:**

- [authentication_level] None required.
- [data_state] The attacker needs the victim's user ObjectId, which is public via GET /users and /db. For PATCH, it also needs a notification id, which the GET returns.

**Remediation:** Require authentication and scope every notification query and update to recipient = req.user._id, dropping the :userId path parameter and the body userId. Deliver MFA codes and reset tokens out-of-band (email or SMS) instead of storing them in the notification feed.

`server/server.js`:
```js
app.get('/notifications', requireAuth, async (req, res) => { res.json(await NotificationModel.find({ recipient: req.user._id }).sort({ createdAt: -1 }).limit(50).lean()); });
app.patch('/notifications/:id/read', requireAuth, async (req, res) => { const r = await NotificationModel.updateOne({ _id: req.params.id, recipient: req.user._id }, { readAt: new Date() }); if (!r.matchedCount) return res.status(404).json({ error: 'Not found' }); res.json({ success: true }); });
app.post('/notifications/read-all', requireAuth, async (req, res) => { await NotificationModel.updateMany({ recipient: req.user._id, readAt: null }, { readAt: new Date() }); res.json({ success: true }); });
// Regression: as M, GET notifications never returns A's records; PATCH on A's id => 404.
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [HIGH] PATCH /orders/:id lets any unauthenticated caller set any order status and returns both parties' email and phone
`shopredlive:express:order-patch-no-participant-or-transition-check`

PATCH /orders/:id never checks that the caller is the order's buyer or seller. actorId is read only to pick who gets a notification. The handler sets order.status = req.body.status without any transition rules. A third party can move pending_payment straight to completed, which marks the listing 'sold' with the buyer set and lets anyone post a review on a completed order. They can move a completed order to refunded or disputed, or back to pending_payment, and can overwrite meetup details. Setting disputed or refunded writes stripe.payoutsHeldUntil (14 days) and payoutsHeldReason on the seller and sends the seller a 'payouts on hold' notification. Nothing in the source reads that hold field, and this route populates the seller without the stripe sub-document, so the Stripe API pause branch is never reached from here. The JSON response is the order with buyer and seller populated with email and phone (server/server.js:1224-1225, 1290), so any caller also gets both parties' contact PII.

**Root cause:** There is no authentication on Express routes. The order handler also has no participant authorization check, no state-machine guard (allowed transitions per role, payment confirmation before completion), and its response returns participant email and phone.

**Intended behavior (the invariant):** Only an authenticated order participant may change an order, and only through role-appropriate transitions. Completed needs verified payment or buyer confirmation. Refunded happens only through the webhook or an admin. Terminal states cannot change. Contact PII must not go to non-participants.

**Trace:**

1. `entrypoint` server/server.js:1216 (app.patch('/orders/:id')): Unauthenticated route. updateData = req.body. actorId is optional and is only deleted from the body.
2. `propagation` server/server.js:1241 (app.patch('/orders/:id')): order.status = updateData.status with no check of previousStatus, caller role or payment state, then saved at 1244.
3. `propagation` server/server.js:1273 (app.patch('/orders/:id')): If completed, the product is updated to status 'sold' with buyer set.
4. `propagation` server/server.js:1280 (app.patch('/orders/:id')): If disputed or refunded, pauseSellerPayouts writes stripe.payoutsHeldUntil/payoutsHeldReason on the seller (server/services/stripe.js:90-95) and the seller gets a hold notification.
5. `sink` server/server.js:1290 (app.patch('/orders/:id')): res.json(order) returns the tampered order, with buyer and seller populated including email and phone (1224-1225), to the caller.

**Evidence:**

- server/models/order.js:11: Status enum allows completed, disputed, refunded and pending_payment. The model has no transition guard.
- server/server.js:1403: POST /reviews only requires order.status === 'completed' when orderId is given, and this flaw lets anyone set that status.
- server/services/stripe.js:97: The Stripe payout pause runs only if seller.stripe.accountId exists. The order route populates the seller with 'name actualName profilePic email phone' only, so it is not reached from this path. payoutsHeldUntil is never read anywhere in server/, src/ or client/.
- server/server.js:1200: GET /orders/user/:userId lists any user's orders (with ids) without authentication.

**Attacker and affected dummy principal:** Unauthenticated non-participant who holds an order id (obtainable from GET /orders/user/:userId).

**Native inputs:**

- `PATCH /orders/<orderId> {"status":"completed","actorId":"<attackerId>"}`
- `PATCH /orders/<orderId> {"status":"refunded"}`
- `PATCH /orders/<orderId> {"status":"pending_payment"}`

**Bounded instructions (local sandbox only):**

1. Run tools/run-sandboxed.sh v-order node vo.cjs order (agents/v-order/scratch/vo.cjs) with the parent stub harness.
2. The script seeds a dummy seller, buyer and attacker, a reserved listing and a pending_payment order. It then PATCHes as the non-participant and reads back the order, the product and the seller user. Harness limits: no schema validation or casting, and simplified populate. All values used are valid for the schema, and the populated email/phone in the response match the field selection in the source (1224-1225).

**Observed output and the invariant it proves:** PATCH as a non-participant returned 200. The order went from pending_payment to completed, and the product became 'sold' with buyer set to the victim buyer. The response included the buyer's email and the seller's phone. completed -> refunded with no actorId returned 200 and wrote the seller hold fields (reason refund_requested). refunded -> pending_payment returned 200 (agents/v-order/artifacts/check-order.txt).

**Conditions and containment:**

- [authentication_level] None: any network client that can reach the Express API (public Railway URL per docs); no auth middleware is registered (server/server.js:69-71 only cors, json, static).
- [data_state] Attacker knows the target order/offer id; user ids are public via GET /users (server/server.js:220) and order ids for any user via GET /orders/user/:userId (server/server.js:1200).
- [system_configuration] cors() with all origins (server/server.js:69) and no session/token on Express routes.

**Remediation:** Authenticate Express requests and require req.user to be order.buyer or order.seller. Enforce an explicit per-role transition map and keep completed and refunded for verified payment, webhook or admin flows. Never assign status straight from the body. Leave email and phone out of the response populate.

`server/server.js`:
```js
const T={pending_meetup:{buyer:['completed','disputed','cancelled'],seller:['cancelled']},shipped:{buyer:['delivered','disputed']},delivered:{buyer:['completed','disputed']}};
const role=String(order.buyer._id)===String(req.user._id)?'buyer':String(order.seller._id)===String(req.user._id)?'seller':null;
if(!role) return res.status(403).json({error:'Forbidden'});
if(updateData.status && !(T[order.status]?.[role]||[]).includes(updateData.status)) return res.status(409).json({error:'Invalid transition'});
// populate buyer/seller with 'name actualName profilePic' only
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [HIGH] Any caller can edit, delete, renew, or un-remove any listing (no seller ownership check on /product/:id mutations)
`shopredlive:express:product-owner-not-enforced`

PATCH /product/:id, DELETE /product/:id, POST /product/:id/renew and POST /product/:id/bump look a product up by path id and mutate it without any caller identity or comparison to product.seller. PATCH applies `$set: req.body` after deleting only seller/buyer/views, so an anonymous client can rewrite name/price/description/images, restore a listing an admin removed (status 'active', moderation {status:'clean'}), and set bumpedAt/expiresAt arbitrarily (bypassing the bump cooldown and expiry). renew reactivates any non-sold/non-removed listing, including 'reserved' ones with a pending order. DELETE removes any listing. (The Next proxy src/app/api/products/[id]/route.js reads params.id synchronously, which is undefined under Next 16, so it is not a working second path; the Express API is the reachable surface.)

**Root cause:** Express routes have no authentication middleware (only cors(), express.json(), static) and the product mutation handlers perform no product.seller == caller check; PATCH additionally mass-assigns req.body (including status, moderation, price, bumpedAt, expiresAt) into the document.

**Intended behavior (the invariant):** Only the authenticated seller of a listing (or an admin via a verified role for moderation fields) may modify, renew, bump or delete it; moderation.* and moderation-driven status 'removed' must be writable only by the admin moderation flow (/reports/:id/action remove_listing/restore_listing).

**Trace:**

1. `entrypoint` server/server.js:545 (app.patch('/product/:id')): Unauthenticated PATCH; productId from path, updateData = req.body.
2. `propagation` server/server.js:555 (app.patch('/product/:id')): Only seller, buyer, views are deleted from the body; status, moderation, price, name, bumpedAt, expiresAt remain. No owner comparison anywhere in the handler.
3. `sink` server/server.js:567 (app.patch('/product/:id')): ProductModel.findByIdAndUpdate(productId, {$set: updateData}) writes attacker-chosen fields into another user's listing.

**Evidence:**

- server/server.js:69: Only global middleware is cors(), express.json() and static uploads; no authentication layer precedes the product routes.
- server/server.js:667: DELETE /product/:id calls findByIdAndDelete(productId) (line 671) with no ownership check.
- server/server.js:612: POST /product/:id/renew sets status 'active' and a new expiry for any listing not 'sold'/'removed' with no ownership check (reactivates 'reserved' listings).
- server/server.js:641: POST /product/:id/bump has no ownership check; its cooldown is moot because PATCH can set bumpedAt directly.
- server/server.js:1579: Admin remove_listing sets status 'removed' and moderation.status 'removed'; both are overwritable through the anonymous PATCH.
- server/models/products.js:24: moderation.status enum includes 'clean' and 'removed', so the restoring PATCH passes runValidators.

**Attacker and affected dummy principal:** Unauthenticated client holding a victim listing id.

**Native inputs:**

- `PATCH /product/<victimListingId> {"status":"active","moderation":{"status":"clean"},"price":1,"name":"pwned"}`
- `PATCH /product/<victimListingId> {"bumpedAt":"2099-01-01T00:00:00Z","expiresAt":"2099-01-01T00:00:00Z"}`
- `POST /product/<reservedListingId>/renew`
- `DELETE /product/<victimListingId>`

**Bounded instructions (local sandbox only):**

1. Run tools/run-sandboxed.sh v-market node vm.cjs (stub harness loads the real server/server.js).
2. Seed a dummy victim user and a listing with status 'removed' and moderation.status 'removed', plus a 'reserved' listing.
3. Invoke PATCH, renew and DELETE with no identity in the request and read the stored products. Harness limits (no Mongoose validation/casting, fake store) do not affect the result because every value used is schema-valid.

**Observed output and the invariant it proves:** Anonymous PATCH -> 200; stored listing status 'active', moderation {status:'clean'}, price 1, name 'pwned', seller unchanged (victim). PATCH bumpedAt/expiresAt 2099 -> 200 and stored. renew of a 'reserved' listing -> 200, status 'active'. DELETE -> 200 and product no longer exists (agents/v-market/artifacts/check-market-repro.txt).

**Conditions and containment:**

- [authentication_level] None: any network client that can reach the Express API (public Railway URL per docs).
- [data_state] Attacker knows the target listing id; listing ids are public via listing/search endpoints.

**Remediation:** Add server-side authentication (session/JWT) middleware and, in every /product/:id mutation, load the product and reject unless product.seller equals the authenticated user id (admins via a verified role). Replace `$set: req.body` with an allowlist of seller-editable fields; never accept moderation, bumpedAt, expiresAt, or status 'removed'/'sold' from sellers; refuse changes to a listing whose moderation.status is 'removed'; renew only 'expired'/'active' listings.

`server/server.js`:
```js
const SELLER_EDITABLE=['name','description','price','images','category','condition','tags','location','negotiable','allowsMeetup','allowsShipping'];
app.patch('/product/:id', requireAuth, async (req,res)=>{
  const p = await ProductModel.findById(req.params.id);
  if(!p) return res.status(404).json({error:'Product not found'});
  if(String(p.seller)!==String(req.user._id)) return res.status(403).json({error:'Forbidden'});
  if(p.moderation?.status==='removed') return res.status(409).json({error:'Listing removed by moderation'});
  const update={}; for(const k of SELLER_EDITABLE) if(k in req.body) update[k]=req.body[k];
  if(['active','draft'].includes(req.body.status) && ['active','draft','expired'].includes(p.status)) update.status=req.body.status;
  const updated = await ProductModel.findByIdAndUpdate(p._id,{$set:update},{new:true,runValidators:true});
  res.json(updated);
});
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [HIGH] Anyone can run admin moderation actions on POST /reports/:id/action by putting an admin's id in actorId
`shopredlive:express:reports-action-admin-from-body-actorid`

The only server-side admin check in the moderation flow looks up isAdmin on the user named by the request body's actorId. Nothing binds actorId to the caller. Admin _ids and their isAdmin flag are returned by the unauthenticated GET /users (and GET /db). Any caller, even with no account, can create a report against any user or listing (POST /reports) and then use an admin's id to suspend that user for any length of time (which blocks login on both the Express and Next login paths), warn them, remove any listing, or restore a removed listing. The audit trail records the impersonated admin's name.

**Root cause:** The Express API has no caller authentication (no session, token or cookie; server.js only registers cors(), express.json() and static middleware at lines 69-71). Admin authorization at server.js:1507-1515 is derived from the client-supplied body field actorId instead of an authenticated principal. Admin identities can be enumerated through public user listings that do not strip isAdmin (server.js:220-224, 168-170).

**Intended behavior (the invariant):** Only an authenticated admin may change moderation state. The admin identity must come from a server-verified session or token, never from request data. Non-admins must get 403 no matter what ids they submit.

**Trace:**

1. `entrypoint` server/server.js:220 (GET /users): Unauthenticated listing returns every user document and excludes only the password, reset-token and MFA-hash fields, so _id and isAdmin are exposed and the attacker learns the admin ids.
2. `propagation` server/server.js:1454 (POST /reports): Attacker creates a report naming the victim user or listing as targetUserId/targetProductId. There is no auth and no reporter binding.
3. `propagation` server/server.js:1507 (POST /reports/:id/action): actorId, action, note and suspensionDays are read from req.body.
4. `propagation` server/server.js:1512 (POST /reports/:id/action): isAdmin is looked up for the body-supplied actorId, so an admin's id passes the 403 check at 1513.
5. `sink` server/server.js:1560 (POST /reports/:id/action suspend_user): UserModel.findByIdAndUpdate sets the target's moderation.status to 'suspended' with an attacker-chosen duration (Math.max(1, suspensionDays), no upper bound). The sibling sinks are warn_user (1536), remove_listing (1584) and restore_listing (1612).

**Evidence:**

- server/server.js:1512: const actor = await UserModel.findById(actorId).select('isAdmin name actualName').lean(): the authority comes from the request body.
- server/server.js:223: The GET /users select excludes only '-password -passwordResetTokenHash -passwordResetExpiresAt -mfa.codeHash', so isAdmin and _id are public. The isAdmin field at server/models/users.js:17 is not select:false.
- server/server.js:69: The only global middleware is cors(), express.json() and express.static (69-71). There is no authentication middleware anywhere in server.js.
- server/server.js:312: Express verify-login rejects suspended accounts, so a forged suspension locks the victim out. The same check is in src/app/api/auth/login/route.js:79.
- src/components/AdminModeration.js:94: The client sends actorId: userId from its localStorage identity. The admin gate is client-only (line 119 user?.isAdmin).
- server/server.js:1645: The action audit record's createdBy is set from the impersonated actor's name, so the forged action looks like it came from the real admin.

**Attacker and affected dummy principal:** Unauthenticated network caller with no account, or an ordinary non-admin user.

**Native inputs:**

- `GET /users -> pick _id where isAdmin === true`
- `POST /reports {"reporterId":"<any user id>","targetUserId":"<victim id>","targetProductId":"<victim listing id>","reason":"spoofed"}`
- `POST /reports/<reportId>/action {"actorId":"<admin id>","action":"suspend_user","suspensionDays":3650}`
- `POST /reports/<reportId>/action {"actorId":"<admin id>","action":"remove_listing"}`

**Bounded instructions (local sandbox only):**

1. Seed dummy users: an admin, an attacker, a victim with an active listing, and a bystander.
2. Call GET /users with no headers and pick the entry with isAdmin true.
3. POST /reports targeting the victim and the listing.
4. Control: POST /reports/<id>/action with the attacker's own id as actorId, and expect 403.
5. Repeat with the discovered admin id for suspend_user and then remove_listing. Inspect the victim, the listing and report.actions.

**Observed output and the invariant it proves:** GET /users returned 200 and exposed the dummy admin's _id with isAdmin true. The control with the attacker's own actorId returned 403 'Admin access required', and the victim's moderation stayed {status:'active'}. With the admin id, suspend_user returned 200 and the victim's moderation became {status:'suspended', suspendedUntil: about 10 years ahead}. remove_listing returned 200, the listing status became 'removed' with removedBy set to the admin id, and both report.actions entries record createdBy 'vadmin'. Bounded local harness check (sandboxed, in-memory Mongoose fake, dummy principals only; artifact agents/v-mod/artifacts/check-mod-reports.txt). The decisive behavior is route-handler logic that does not depend on schema validation or casting: all ids are valid ObjectId strings and all values are within schema enums.

**Conditions and containment:**

- [authentication_level] None required. The Express API accepts requests with no credentials, and CORS allows all origins.
- [data_state] At least one user with isAdmin=true exists, and the attacker can read its _id from GET /users or GET /db.
- [network_routing] The attacker can reach the Express backend. Per the architecture docs, the browser calls it at a public URL.

**Remediation:** Authenticate Express requests with a server-verified session or JWT and derive the actor from it. Require isAdmin on the authenticated principal through shared middleware applied to every moderation route, and ignore any body actorId. Cap suspensionDays, and strip isAdmin from public user projections.

`server/server.js`:
```js
function requireAdmin(req,res,next){ if(!req.auth?.userId) return res.status(401).end(); UserModel.findById(req.auth.userId).select('isAdmin').lean().then(u=> u?.isAdmin ? (req.adminId=req.auth.userId, next()) : res.status(403).json({error:'Admin access required'})).catch(next); }
app.post('/reports/:id/action', requireAuth, requireAdmin, async (req,res)=>{ const actorId = req.adminId; const { action, note, suspensionDays } = req.body || {}; /* ... */ });
// Regression: a non-admin session posting {actorId:<adminId>} must get 403 and leave the target's moderation unchanged.
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [HIGH] Unauthenticated bulk disclosure of user PII and security metadata via Express read endpoints with no authorization and projections that hide only credential hashes
`shopredlive:server:response-projection-pii-disclosure`

Every Express read endpoint is reachable by an anonymous caller (no session, token or cookie; CORS *), and object ids are themselves public through GET /users and GET /db. GET /db, GET /users and GET /user/:id use a projection that excludes only credential hashes (-password -passwordResetTokenHash -passwordResetExpiresAt -mfa.codeHash). They still return every PII and security field: email, phone, lastLoginIp, lastLoginGeo, the full knownDevices array (device fingerprint, ip, geo, user-agent, platform label, trusted flag), stripe.accountId, isAdmin, moderation status, and the plaintext query text of private savedSearches. GET /user/:id/devices returns knownDevices directly, GET /product/:id populates seller and buyer email, and GET /reports populates reporter and target email plus free-text report details, all with no authorization. The leaked knownDevices entry also weakens the new-device MFA step-up. The device fingerprint is sha256(user-agent|accept-language|sec-ch-ua|sec-ch-ua-platform|ip) truncated, and both the fingerprint and three of its five inputs are returned. The ip is also attacker-supplied through X-Forwarded-For. That leaves two low-entropy headers to brute-force offline against the leaked hash, after which an attacker who has the password logs in without MFA.

**Root cause:** The Express API has no caller authentication (shared root cause). These read handlers add to it with projections that strip only credential hashes instead of allowing a public field set. With no per-request identity, no handler checks whether the caller may read the selected record. The .select() and .populate() projections therefore send PII and security metadata, notably knownDevices and lastLoginIp, to any reader across the browser-to-Express boundary.

**Intended behavior (the invariant):** A user's email, phone, login IP and geo, device fingerprints and trust state, payout account id, private saved-search terms, and admin/moderation flags are protected PII or security state. Read endpoints should return only the fields the requesting principal may see (for example a public seller card), and must authorize the reader before returning another account's record.

**Trace:**

1. `entrypoint` server/server.js:220 (app.get('/users')): Anonymous HTTP GET. No authentication middleware runs (app.use registers only cors(), express.json() and static), so any caller reaches this handler for every account.
2. `propagation` server/server.js:223 (UserModel.find().select('-password -passwordResetTokenHash -passwordResetExpiresAt -mfa.codeHash')): The projection excludes only credential hashes. PII and security fields (email, phone, lastLoginIp, knownDevices, stripe.accountId, savedSearches, isAdmin, moderation) stay in the result.
3. `sink` server/server.js:226 (res.json(users)): Full user documents for all accounts are serialized to the anonymous caller.

**Evidence:**

- server/server.js:236: GET /user/:id (route at line 233) uses the same projection that hides only credential hashes and returns one account's full PII to any caller.
- server/server.js:246: GET /user/:id/devices returns knownDevices (fingerprint, ip, geo, userAgent, label, trusted) with no authorization.
- server/server.js:168: GET /db (route at line 152) returns all users with the same projection, plus products with seller and buyer email populated (lines 155-162).
- server/server.js:479: GET /product/:id populates seller email (and buyer email at line 483) for any anonymous viewer of a listing.
- server/server.js:1438: GET /reports populates reporter and targetUser email (plus the target's moderation status) and returns free-text report details with no admin check.
- server/server.js:369: The verify-login success response deletes only password from user.toObject(), so the mfa subdocument (and passwordResetTokenHash when set) is returned to the logging-in client. Observed: the mfa key is present.
- server/services/security.js:25: buildDeviceFingerprint hashes user-agent, accept-language, sec-ch-ua, sec-ch-ua-platform and ip (XFF-controlled, lines 11-15). The leaked device entry discloses the user-agent, platform label, ip and the fingerprint itself, which allows offline reconstruction of the fingerprint.
- server/services/security.js:147: requireMfa is false when the fingerprint matches a trusted known device and the ip and geo match the last login, so the reconstructed headers skip the MFA step-up.

**Attacker and affected dummy principal:** An anonymous internet client enumerating the marketplace API to harvest user PII and security metadata.

**Native inputs:**

- `GET /users`
- `GET /user/<victimId>`
- `GET /user/<victimId>/devices`
- `GET /db`
- `GET /product/<productId>`
- `GET /reports`
- `POST /users/verify-login {email, password} with headers user-agent/sec-ch-ua-platform/x-forwarded-for from the leaked device plus the offline-recovered accept-language and sec-ch-ua`

**Bounded instructions (local sandbox only):**

1. Inside the sandbox (tools/run-sandboxed.sh v-msg node v.cjs), load the real server/server.js through the parent stub harness.
2. Create dummy users (victim A with phone, stripe.accountId and a savedSearch), a product (seller B, buyer A) and a report. Have A log in once through POST /users/verify-login so that knownDevices and lastLoginIp are populated.
3. Send the GET payloads with no auth headers through h.invoke and record the returned fields.
4. Offline, hash candidate (accept-language, sec-ch-ua) pairs together with the leaked userAgent, label and ip until the result equals the leaked fingerprint. Then send one verify-login with the reconstructed headers, plus a control request with a wrong accept-language.

**Observed output and the invariant it proves:** Anonymous GET /user/A returned email, phone, lastLoginIp=203.0.113.7, lastLoginGeo, stripe.accountId=acct_dummy_a, savedSearches[0].query='dummy private term', isAdmin, moderation and the full knownDevices entry (fingerprint, label, userAgent, ip, geo, trusted). No password or mfa.codeHash was returned. GET /users returned every account's email and device count. GET /db returned all users plus product seller and buyer emails. GET /user/A/devices returned the device entry. GET /product/P returned seller.email and buyer.email. GET /reports returned reporter and target email and the report details. Offline reconstruction matched the leaked fingerprint at the 19th candidate pair with no server requests. verify-login with the reconstructed headers then returned validPassword=true with no mfaRequired and created 0 new notifications, while the wrong-accept-language control returned mfaRequired=true. The verify-login success response included the mfa subdocument. Evidence: agents/v-msg/artifacts/check-v-leak.txt. Harness fidelity: in-memory mongoose/express fakes (simplified projection, no schema casting), fake bcrypt. Exclusion projection and res.json serialization of plain schema paths behave the same in real Mongoose.

**Conditions and containment:**

- [authentication_level] The attacker is an anonymous network client. No credentials, session, token or cookie are needed to reach these endpoints.
- [data_state] Target accounts exist. knownDevices and lastLoginIp are populated after a login. The product and report variants need such records to exist. The MFA step-up bypass also needs the victim's password.
- [system_configuration] Express is deployed as documented on a public URL with cors() allowing all origins and no auth layer. Object ids are discoverable via GET /users and GET /db.

**Remediation:** Add caller authentication and authorization to the Express API (shared fix). Change these read handlers from credential-hash exclusion lists to explicit lists of allowed public fields. Other users get only a public profile or seller card (name, actualName, profilePic, karma, isVerifiedStudent). Only the authenticated owner or an admin gets the full record. Never return email, phone, lastLoginIp/Geo, knownDevices, stripe.accountId, savedSearches, isAdmin, moderation, passwordResetTokenHash or the mfa subdocument to an unauthorized reader. Restrict GET /reports and the device routes to authenticated admins or owners. Strip passwordResetTokenHash and mfa from the verify-login response. Consider binding trusted devices to a server-issued random device cookie instead of a hash of request headers.

`server/server.js`:
```js
// GET /users: return allowed public fields only
const users = await UserModel.find().select('name actualName profilePic karma isVerifiedStudent createdAt').populate('products', 'name images price').exec();
// GET /user/:id: owner/admin get full record (minus secrets); others get the public card
// GET /user/:id/devices, PATCH .../devices/revoke, GET /reports: require authenticated owner/admin
// verify-login success: const plain = user.toObject(); for (const k of ['password','passwordResetTokenHash','passwordResetExpiresAt','mfa']) delete plain[k];
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [MEDIUM] Any unauthenticated caller can lock any account out of login with 5 requests, then keep it locked with 1 request per 30 minutes
`shopredlive:auth:attacker-triggerable-account-lockout`

POST /users/verify-login on Express has no CAPTCHA. Each wrong password increments the target account's failedLoginAttempts, and once the count reaches 5 it sets lockUntil 30 minutes ahead. Both Express (server.js:294) and the Next UI login (login/route.js:65) check isLocked() before the password, so the owner gets 423 even with the correct password. Only a successful login or a password reset resets failedLoginAttempts. Lock expiry does not reset it, so after the first lock, one wrong attempt per expiry (count 6, 7, ...) re-arms another 30-minute lock. The per-key rate limit (8 per 15 minutes, keyed on X-Forwarded-For, the body email and User-Agent) does not stop 5 attempts, and its key is caller-chosen. Target emails are published by unauthenticated GET /users and GET /db. The Next route reaches the same lock behind a cheap proof-of-work CAPTCHA.

**Root cause:** The lockout counter and lock are stored per target account and incremented by unauthenticated failures from any source (server.js:299-304; src/app/api/auth/login/route.js:30-36). The lock is checked before password verification (server.js:294; login/route.js:65), and the counter is not reset when a lock expires.

**Intended behavior (the invariant):** Failed attempts by a third party should throttle that source (per IP or device, with CAPTCHA escalation or progressive delay) and must not prevent the legitimate owner, who presents the correct password (and MFA), from signing in.

**Trace:**

1. `entrypoint` server/server.js:281 (POST /users/verify-login): Unauthenticated JSON {email,password}. The rate limit at 283 allows 8 per (X-Forwarded-For, email, User-Agent) key per 15 minutes. There is no CAPTCHA.
2. `propagation` server/server.js:300 (POST /users/verify-login): On a bcrypt mismatch, failedLoginAttempts += 1. At >= 5, lockUntil = now + 30 min (302), saved to the shared User document (304).
3. `propagation` server/models/users.js:102 (UserSchema.methods.isLocked): isLocked() is true while lockUntil is in the future.
4. `sink` server/server.js:294 (POST /users/verify-login): Returns 423 'Account locked' before bcrypt.compare, so the owner's correct password is refused. The same check-before-password is at src/app/api/auth/login/route.js:65.

**Evidence:**

- server/server.js:220: GET /users (no auth) returns every user with email (the select excludes only password, reset and MFA hashes), so targets are discoverable.
- server/server.js:348: failedLoginAttempts is reset only on successful login (348), so after the first lock it stays >= 5 and one further wrong attempt re-locks.
- src/app/api/auth/login/route.js:30: recordLoginFailure applies the same 5-attempt, 30-minute lock in the Next UI login against the User collection, and isLocked is checked at line 65 before validatePassword at 69.
- src/app/api/auth/password-reset/route.js:86: Password reset clears failedLoginAttempts and lockUntil, but the attacker can re-lock with 5 more requests.
- server/services/security.js:74: The rate-limit key uses the client-supplied X-Forwarded-For, email and User-Agent, and the limit (8) exceeds the 5 failures needed.

**Attacker and affected dummy principal:** Anonymous internet client holding only the victim's email address.

**Native inputs:**

- `POST /users/verify-login {"email":"<victim email>","password":"wrongN"} sent 5 times, then once after each lock expiry`

**Bounded instructions (local sandbox only):**

1. In the parent-provided harness (fake mongoose/bcrypt), create a dummy user with a known password hash.
2. Invoke POST /users/verify-login 5 times with that email and wrong passwords from one X-Forwarded-For/User-Agent.
3. Invoke POST /users/verify-login with the correct password from a different X-Forwarded-For/User-Agent and observe 423.
4. Set the dummy document's lockUntil to the past (simulating expiry), send one wrong attempt, then retry the correct password and observe 423 again.

**Observed output and the invariant it proves:** 5 x 401 {validEmail:true,validPassword:false}, then failedLoginAttempts=5 and lockUntil 30 minutes ahead. The owner's correct password returns 423 'Account locked'. After expiry, one wrong attempt sets failedLoginAttempts=6 with a new 30-minute lock, and the owner gets 423 again. Next /api/auth/login behaves the same (423 before the password check). Fidelity: fake bcrypt and mongoose. The lock logic is plain JavaScript on document fields and does not depend on them.

**Conditions and containment:**

- [authentication_level] None. An anonymous caller who knows the victim's email, which is public via GET /users or GET /db.
- [data_state] The victim account exists. To keep it locked, the attacker sends one wrong attempt after each 30-minute expiry (5 attempts only for the first lock or after a reset or successful login).

**Remediation:** Do not let unauthenticated failures deny the owner. Throttle failures per source (IP or device, using the platform-provided client IP rather than raw X-Forwarded-For), add CAPTCHA escalation on Express as on Next, and replace the hard account lock with a progressive delay. Alternatively, let a correct password plus MFA from a known device through a lock. Reset the counter when a lock expires.

`server/server.js`:
```js
// /users/verify-login: verify first; a lock only blocks unknown devices
const match = await bcrypt.compare(String(password || ''), user.password);
const deviceIsKnown = (user.knownDevices || []).some(d => d.fingerprint === buildDeviceFingerprint(req) && d.trusted !== false);
if (user.isLocked() && !(match && deviceIsKnown)) {
  return res.status(423).json({ error: 'Account locked' });
}
if (!match) {
  if (user.lockUntil && user.lockUntil.getTime() <= Date.now()) user.failedLoginAttempts = 0;
  user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
  if (user.failedLoginAttempts >= 5) user.lockUntil = new Date(Date.now() + 30 * 60 * 1000);
  await user.save();
  return res.status(401).json({ validPassword: false });
}
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [MEDIUM] MFA challenge has no attempt limit, and the login rate limit is keyed on a client-chosen X-Forwarded-For
`shopredlive:auth:mfa-no-attempt-limit-spoofable-rate-key`

verifyMfaChallenge never counts failures or invalidates a challenge on a wrong code. Wrong MFA codes do not increment failedLoginAttempts on either login route. The only throttle is checkRateLimit, keyed on the first X-Forwarded-For value. On the Next route the email part of the key is always empty, because req.body is undefined on a Request. A password holder who rotates XFF can therefore submit unlimited guesses against one 10-minute challenge. The code is a 6-digit Math.random value.

**Root cause:** No per-challenge attempt counter (src/lib/security.js:184-187; server/services/security.js mirrors it), MFA failures excluded from lockout (login/route.js:119-121; server.js:342-345), and the rate-limit key derived from an untrusted header (src/lib/security.js:11-19,73-78).

**Intended behavior (the invariant):** Invalidate a challenge after a few wrong codes, count MFA failures toward lockout, key rate limits on a trusted client address plus the account, and generate codes with crypto.randomInt.

**Trace:**

1. `entrypoint` src/app/api/auth/login/route.js:118 (POST): Second leg submits mfaChallengeId and mfaCode, together with the known password.
2. `propagation` src/lib/security.js:77 (createRateLimitKey): Key is the attacker-chosen first XFF value plus a hash of (empty email, user-agent).
3. `propagation` src/lib/security.js:185 (verifyMfaChallenge): A mismatch returns invalid_code without consuming or counting the challenge.
4. `sink` src/app/api/auth/login/route.js:120 (POST): Returns 401 without recordLoginFailure, so the challenge stays live for further guesses.

**Evidence:**

- src/lib/security.js:150: 6-digit code from Math.random (900,000 values).
- server/server.js:342: Express /users/verify-login has the same unbounded verification. Its rate key includes the email but still uses the XFF first value.

**Attacker and affected dummy principal:** Holder of a dummy user's password on a new device, in the local harness.

**Native inputs:**

- `40x POST /api/auth/login {email,password,mfaChallengeId,mfaCode:'1000NN'} with X-Forwarded-For 192.0.2.<10+i>`
- `12x the same with a fixed X-Forwarded-For (control)`
- `20x POST /users/verify-login {email,password,mfaChallengeId,mfaCode} with rotated XFF`

**Bounded instructions (local sandbox only):**

1. Trigger MFA from a new device with the correct password.
2. Submit wrong codes, rotating XFF on each request.
3. Check the user's failedLoginAttempts and mfa.activeChallengeId.
4. Submit the correct code.

**Observed output and the invariant it proves:** Rotated XFF: 0 of 40 requests were rate-limited, all returned invalid_code, failedLoginAttempts stayed 0, and the challenge stayed active. The correct code then returned 200. Fixed XFF control: 4 of 12 returned 429. Express: 0 of 20 returned 429. Harness fidelity: fake mongoose (no schema validation/casting), deterministic fake bcrypt, express/Next middleware no-ops; the path relies on none of these because source has no auth middleware.

**Conditions and containment:**

- [authentication_level] The caller knows the target's password (first factor).
- [network_routing] The deployed ingress must forward a client-supplied first X-Forwarded-For value. This is not source-visible; the code trusts the header unconditionally. Without it the per-IP limit (8 per 15 minutes) leaves guessing practical only with many source addresses.
- [timing_dependency] Each challenge expires after 10 minutes. Expected work is about 6e5 guesses for a 50% chance, spread over repeated challenges.

**Remediation:** Add an attempts counter to each challenge and invalidate it after 5 wrong codes. Count MFA failures toward lockout. Use crypto.randomInt for codes. Derive the client IP only from a configured trusted proxy hop, and include the account in the rate-limit key.

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [MEDIUM] Next.js register and password-reset routes store user passwords in plaintext
`shopredlive:auth:next-plaintext-password-storage`

POST /api/auth/register (the endpoint the Next signup page calls) and PATCH /api/auth/password-reset write the submitted password string straight into User.password. src/models/User.js declares no pre('save') hashing hook, so every account created or reset through the primary UI stores a reusable plaintext password in MongoDB. The Express /register sibling bcrypt-hashes. A reset also overwrites an existing valid bcrypt hash with plaintext. Because validatePassword runs bcrypt.compare against the stored value, these accounts then fail to log in. The plaintext is readable by anyone who can read the users collection (database or backup access). It is also readable through any API response that returns full user documents: in this codebase, anonymous Express PATCH /product/:id returns populate('seller buyer') with the password field (that leak is owned by another finding).

**Root cause:** Registration and password-reset logic were reimplemented in Next route handlers without the encrypt() bcrypt step used by Express (server/server.js:144-146, 440), and the Next User model relies on callers to hash but has no pre-save hook.

**Intended behavior (the invariant):** Every write of User.password, on every route, stores only a salted bcrypt hash, matching Express encrypt().

**Trace:**

1. `entrypoint` src/app/api/auth/register/route.js:13 (POST /api/auth/register): Anonymous registration handler, called by src/app/signup/page.js:54.
2. `propagation` src/app/api/auth/register/route.js:30 (POST /api/auth/register): password = String(body.password), taken verbatim from the request body.
3. `propagation` src/app/api/auth/register/route.js:48 (POST /api/auth/register): The raw password is passed to new UserModel({... password ...}).
4. `sink` src/app/api/auth/register/route.js:68 (POST /api/auth/register): user.save() persists the plaintext; src/models/User.js has no pre-save hook.

**Evidence:**

- src/app/api/auth/password-reset/route.js:83: The reset PATCH assigns user.password = newPassword (raw body value, line 63) and saves it at line 88 without hashing.
- src/models/User.js:10: password: { type: String, required: true }; the model declares no pre('save') hook or hashing anywhere.
- src/models/User.js:93: validatePassword uses bcrypt.compare against the stored value, so accounts stored in plaintext cannot log in.
- server/server.js:440: The Express /register sibling hashes with encrypt() (bcrypt genSalt/hash at lines 144-146), so the two paths behave differently.
- server/server.js:569: Example API disclosure path (owned by another finding): anonymous PATCH /product/:id returns populate('seller buyer') full user documents including password; server/models/users.js has no select:false.

**Attacker and affected dummy principal:** Local sandboxed harness that calls the real Next route handlers with dummy principals and then inspects the stored User document.

**Native inputs:**

- `POST /api/auth/register {"first":"Dummy","last":"Verifier","username":"vauth2dummy","email":"not-mine.vauth2@stonybrook.edu","password":"VA2-dummy-Reg#1","captcha":<solved PoW>}`
- `POST /api/auth/password-reset {"email":"reset.vauth2@example.edu","captcha":<solved PoW>} then PATCH /api/auth/password-reset {"email":"reset.vauth2@example.edu","token":<token>,"newPassword":"VA2-dummy-New#2"}`

**Bounded instructions (local sandbox only):**

1. Run: run-sandboxed.sh v-auth2 node --import tools/harness/register.mjs next-auth.mjs. The script solves a PoW challenge through src/lib/security.js issueCaptchaChallenge and calls the route modules' POST/PATCH directly.
2. After registering, load the stored User by the returned userId and compare its password field to the submitted value; then call Next login with the correct password.
3. For reset, seed a dummy user whose password is in bcrypt format, request a reset (NODE_ENV=test echoes the token), confirm the reset with newPassword, and read the stored password field.

**Observed output and the invariant it proves:** agents/v-auth2/artifacts/check-next-auth.txt. Register returned 201, and the stored password equals the submitted plaintext (no $2 prefix). Next login with the correct password returned 401 (validPassword:false). The reset confirm returned 200, and the stored password equals newPassword with no $2 prefix, replacing the prior bcrypt-format value. agents/v-auth2/artifacts/check-populate-password.txt: anonymous PATCH /product/:id with an empty body returned the seller's stored password field (shared-DB assumption). Fidelity: the harness fakes mongoose (no schema validation or casting, simplified populate) and bcrypt (compare is false for non-$2 values, as real bcrypt is for non-hash strings). The plaintext-storage result does not depend on these fakes, because source contains no hashing on either Next path.

**Conditions and containment:**

- [data_state] The account was created through Next /api/auth/register (the primary signup UI) or had its password reset through Next /api/auth/password-reset.
- [environmental_dependency] Disclosure of the stored value requires read access to the users collection (database or backup), or an API path that returns full user documents. The PATCH /product/:id populate path only applies if Express and Next share the database: Express hard-codes its URI at server/server.js:82, while Next uses MONGODB_URI. The architecture summary states that they share it.

**Remediation:** Hash in the model so every writer is covered: add a pre('save') hook that bcrypt-hashes password whenever it is modified and is not already a bcrypt hash, or hash in both Next routes before save. Force a reset for existing accounts whose stored value does not start with $2. Separately, stop returning password fields from populate (select:false on the schema).

`src/models/User.js`:
```js
UserSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  if (/^\$2[aby]\$\d{2}\$/.test(this.password)) return;
  this.password = await bcrypt.hash(this.password, 10);
});
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [MEDIUM] Verified-student badge granted for any claimed @stonybrook.edu email without proof of mailbox ownership
`shopredlive:auth:verified-student-badge-without-email-proof`

Both registration paths (Next /api/auth/register and Express POST /register) set isVerifiedStudent=true from the email suffix alone. Neither sends a confirmation link or code. A registrant can claim another student's @stonybrook.edu address, or any *.stonybrook.edu subdomain address, and receive the 'SBU Verified' badge, which the profile and reputation badges show as 'Verified Stony Brook student'. Because emails are unique and the Next route rejects an existing email, the genuine mailbox owner can then no longer register with that address.

**Root cause:** Student verification is derived from a user-supplied string (isSbuEmail suffix check) rather than from demonstrated control of the mailbox.

**Intended behavior (the invariant):** isVerifiedStudent becomes true only after the user redeems a single-use, expiring token sent to the claimed address; an unconfirmed registration does not permanently reserve the address.

**Trace:**

1. `entrypoint` src/app/api/auth/register/route.js:13 (POST /api/auth/register): Anonymous registration handler.
2. `propagation` src/app/api/auth/register/route.js:29 (POST /api/auth/register): The email is taken from the request body.
3. `propagation` src/app/api/auth/register/route.js:10 (isSbuEmail): Suffix check only (@stonybrook.edu or .stonybrook.edu).
4. `sink` src/app/api/auth/register/route.js:55 (POST /api/auth/register): isVerifiedStudent: isSbuEmail(email) is stored at creation with no confirmation step.

**Evidence:**

- server/server.js:452: The Express /register sibling stores isVerifiedStudent from the same suffix check (isSbuEmail at line 431, applied at line 439).
- src/components/Profile.js:504: The 'SBU Verified' chip is rendered to profile viewers when isVerifiedStudent is true.
- src/lib/reputation.js:4: The reputation badge 'Verified Stony Brook student' is derived from the same flag.
- src/app/api/auth/register/route.js:39: An existing email or username is rejected with 400, so a squatted address blocks the real owner; src/models/User.js:11 also marks email unique.

**Attacker and affected dummy principal:** A registrant who does not control the claimed Stony Brook mailbox.

**Native inputs:**

- `POST /api/auth/register {"first":"Dummy","last":"Verifier","username":"vauth2dummy","email":"not-mine.vauth2@stonybrook.edu","password":"VA2-dummy-Reg#1","captcha":<solved PoW>}`
- `POST /register {"first":"Bot","last":"N0","username":"va2bot0","email":"va2bot0@stonybrook.edu","password":"va2-dummy-0","img":""}`

**Bounded instructions (local sandbox only):**

1. Run run-sandboxed.sh v-auth2 node --import tools/harness/register.mjs next-auth.mjs: register the dummy address through the Next route, read the response and the stored isVerifiedStudent, then register again with the same email under a different username.
2. Run run-sandboxed.sh v-auth2 node express-reg.cjs: register through Express POST /register and read the response and the stored isVerifiedStudent.

**Observed output and the invariant it proves:** agents/v-auth2/artifacts/check-next-auth.txt: the Next register response had isVerifiedStudent true, the stored isVerifiedStudent was true, and no confirmation step exists. A second registration of the same email under another username returned 400 'Email or username already exists'. agents/v-auth2/artifacts/check-express-register.txt: the Express response and stored document both had isVerifiedStudent true. Fidelity: the fake mongoose does not enforce unique indexes; the observed 400 comes from the route's own findOne check, so it is independent of that limit.

**Conditions and containment:**

- [authentication_level] Unauthenticated registrant; Next requires solving a PoW CAPTCHA, while Express /register requires nothing.
- [data_state] For the squatting effect, the target address is not yet registered.

**Remediation:** Create users with isVerifiedStudent=false on both routes. Email a single-use, hashed, expiring token to the claimed address and set the flag only on redemption. Expire unconfirmed registrations so they do not hold the address indefinitely. Also exclude isVerifiedStudent from user-writable update paths.

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [MEDIUM] POST /newProduct trusts body product.seller, letting anyone create listings attributed to another user
`shopredlive:express:newproduct-seller-from-body`

/newProduct builds the listing with seller: product.seller from the request body and pushes the new id into that user's products array. status, views, buyer and expiresAt are also taken from the body. An anonymous client can publish listings under a victim's name/karma/verified badge or seed fake 'sold' history and view counts.

**Root cause:** Listing ownership identity comes from the request body; Express has no authenticated principal and no check binds seller to the caller. Server-controlled fields (status, views, buyer, expiresAt) are also client-supplied.

**Intended behavior (the invariant):** seller must be the authenticated caller; status must start as active/draft; views 0; buyer unset; expiresAt server-computed.

**Trace:**

1. `entrypoint` server/server.js:690 (app.post('/newProduct')): Unauthenticated; product object from req.body.
2. `propagation` server/server.js:704 (app.post('/newProduct')): seller: product.seller copied from body with no caller comparison; status (711), views, buyer, expiresAt (716) also from body.
3. `sink` server/server.js:722 (app.post('/newProduct')): Listing saved and its id pushed into the victim's UserModel.products.

**Evidence:**

- src/app/api/products/route.js:28: Next POST /api/products proxies the body to /newProduct unchanged (second path; no params dependency).
- server/server.js:474: GET /product/:id populates seller name/email/karma/isVerifiedStudent, so forged listings display the victim's identity.
- server/server.js:220: GET /users exposes user ids, so victim ids are obtainable.

**Attacker and affected dummy principal:** Unauthenticated client knowing a victim user id.

**Native inputs:**

- `POST /newProduct {"product":{"name":"fake","description":"x","price":5,"seller":"<victimUserId>","status":"sold","views":99999}}`

**Bounded instructions (local sandbox only):**

1. Run tools/run-sandboxed.sh v-market node vm.cjs (stub harness loads the real server/server.js).
2. Send the payload with a dummy victim's id and read the stored product and victim user. Values used are schema-valid, so harness fidelity limits do not affect the result.

**Observed output and the invariant it proves:** 200; stored listing seller = victim, status 'sold', views 99999; victim user.products contains the forged listing (agents/v-market/artifacts/check-market-repro.txt).

**Conditions and containment:**

- [authentication_level] None: any network client that can reach the Express API (public Railway URL per docs).
- [data_state] Attacker knows the victim user id (public via GET /users and listing seller populate).

**Remediation:** Derive seller from the authenticated session (req.user._id); ignore body seller/buyer/views/expiresAt, restrict status to active|draft, and reject suspended/banned users.

`server/server.js`:
```js
seller: req.user._id, buyer: null, views: 0, status: product.status==='draft'?'draft':'active', expiresAt: computeExpiresAt(),
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [MEDIUM] Offer accept/decline and contact-share trust body actorId, allowing seller/buyer impersonation and disclosure of participants' email and phone
`shopredlive:express:offer-contact-share-actorid-spoofable`

PATCH /offers/:id and POST /orders/:id/contact-share decide who the caller is by comparing body actorId with the stored seller or buyer id, and those ids are public. A caller who passes the seller's id can accept their own offer at any amount (0.01) on any active listing. That creates a pending_payment order at the offer price and sets the listing to 'reserved', which closes it to new offers. The same trick declines other buyers' offers. A caller who passes either participant's id to contact-share marks that party as having consented, copies the party's email and phone into the order's contactExchange, and gets them back in the response.

**Root cause:** Authorization compares a client-supplied value (body actorId) with a public stored participant id instead of an authenticated principal. Express has no authentication at all.

**Intended behavior (the invariant):** Only the authenticated seller may accept or decline, only the authenticated buyer may withdraw, and only an authenticated participant may share their own contact details. Contact details go only to the other participant.

**Trace:**

1. `entrypoint` server/server.js:1296 (app.post('/orders/:id/contact-share')): Unauthenticated route. actorId comes from the body (1298).
2. `propagation` server/server.js:1311 (app.post('/orders/:id/contact-share')): An actorId equal to the public buyer id (or the seller id, at 1316) passes the participant check. That party's email and phone are copied into contactExchange and the share flag is set.
3. `sink` server/server.js:1341 (app.post('/orders/:id/contact-share')): The response returns contactExchange, including that party's email and phone, to the caller.

**Evidence:**

- server/server.js:1154: PATCH /offers/:id allows accept or decline when body actorId equals the offer.seller id.
- server/server.js:1181: An accepted offer creates a pending_payment order at offer.amount, and the listing is set to 'reserved' (1191), which closes it to new offers (1092).
- server/server.js:1081: POST /offers takes buyerId from the body, so offers can be placed as any user.
- server/server.js:220: GET /users returns every user, ids included, without authentication.

**Attacker and affected dummy principal:** Unauthenticated client that read the seller and buyer ids from public endpoints.

**Native inputs:**

- `POST /offers {"productId":"<id>","buyerId":"<attackerId>","amount":0.01}`
- `PATCH /offers/<offerId> {"status":"accepted","actorId":"<sellerId>"}`
- `POST /orders/<orderId>/contact-share {"actorId":"<buyerId>"}`

**Bounded instructions (local sandbox only):**

1. Run tools/run-sandboxed.sh v-order node vo.cjs offer (agents/v-order/scratch/vo.cjs) with the parent stub harness and dummy users.
2. The script creates an offer as the attacker and tries to accept it with the attacker's own id (control) and then with the seller's id. It then tries contact-share on a seller/buyer order with the attacker's own id (control) and then with the buyer's id. Harness limits: no schema validation or casting. All values used are schema-valid, and the authorization decision is a plain string comparison that does not depend on those limits.

**Observed output and the invariant it proves:** Accept with the attacker's own id returned 403 (control). Accept with the spoofed seller id returned 200: one order at price 0.01, status pending_payment, buyer = attacker, listing 'reserved'. A later offer from another buyer got 400 'Offers are closed for this listing'. contact-share with the attacker's id returned 403 (control). With the spoofed buyer id it returned 200 with {buyerShared:true, buyerEmail:'vbuyer@example.test', buyerPhone:'555-0102'} (agents/v-order/artifacts/check-offer.txt).

**Conditions and containment:**

- [authentication_level] None: any network client that can reach the Express API (public Railway URL per docs); no auth middleware is registered (server/server.js:69-71 only cors, json, static).
- [data_state] Attacker knows the target order/offer id; user ids are public via GET /users (server/server.js:220) and order ids for any user via GET /orders/user/:userId (server/server.js:1200).
- [system_configuration] cors() with all origins (server/server.js:69) and no session/token on Express routes.

**Remediation:** In PATCH /offers/:id, POST /offers (buyerId) and POST /orders/:id/contact-share, replace body actorId and buyerId with the authenticated principal. Return contact details only to the other authenticated participant.

`server/server.js`:
```js
const actorId = String(req.user._id); // from auth middleware, never req.body
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [MEDIUM] GET /reports and PATCH /reports/:id have no admin check: anyone can read the moderation queue and dismiss reports with a forged moderator name
`shopredlive:express:reports-queue-no-admin-check`

GET /reports returns the whole moderation queue to any caller, with reporter and target names and emails and the target's moderation state. PATCH /reports/:id lets any caller set a report's status (open/reviewing/resolved/dismissed) and add moderator notes under any 'moderator' name. Neither route has even the body-actorId check that /reports/:id/action has, so a reported user can dismiss reports against themselves under an admin's name.

**Root cause:** The Express API has no caller authentication. The report triage routes (server.js:1424 and 1471-1503) also lack the admin authorization of the sibling /reports/:id/action route, so the same report state can be changed through a weaker path. The note author comes from the body (1488).

**Intended behavior (the invariant):** Only authenticated admins may list reports or change report status and notes. Note authorship must come from the authenticated admin.

**Trace:**

1. `entrypoint` server/server.js:1471 (PATCH /reports/:id): Unauthenticated route. status, note and moderator are taken from req.body (1473).
2. `propagation` server/server.js:1476 (PATCH /reports/:id): status is checked only against the allowed-status list. There is no actor or role check.
3. `propagation` server/server.js:1488 (PATCH /reports/:id): moderatorNotes.createdBy = moderator || 'system', so the attribution is client-controlled.
4. `sink` server/server.js:1497 (PATCH /reports/:id): ReportModel.findByIdAndUpdate persists the status change and the forged note.

**Evidence:**

- server/server.js:1424: GET /reports has no auth or admin check. It populates the reporter (name, email), targetUser (name, email, moderation) and targetProduct for all reports.
- server/server.js:1512: The sibling action route does check isAdmin (weakly), so the same resource is reachable through paths with inconsistent checks.
- src/components/AdminModeration.js:63: The UI loads the queue from GET /reports behind only a client-side isAdmin check (line 119).

**Attacker and affected dummy principal:** Unauthenticated caller, or a reported user.

**Native inputs:**

- `GET /reports?status=all`
- `PATCH /reports/<reportId> {"status":"dismissed","note":"no violation","moderator":"vadmin"}`

**Bounded instructions (local sandbox only):**

1. Seed dummy users. A bystander files a report against the attacker.
2. Call GET /reports with no identity.
3. PATCH that report with no identity, setting status dismissed and a forged moderator name, then read the report back.

**Observed output and the invariant it proves:** GET /reports with no identity returned 200 with the report list. PATCH returned 200, and the report against the attacker became status 'dismissed' with moderatorNotes [{note:'no violation', createdBy:'vadmin'}]. Bounded local harness check (sandboxed, in-memory Mongoose fake, dummy principals only; artifact agents/v-mod/artifacts/check-mod-reports.txt). The decisive behavior is route-handler logic that does not depend on schema validation or casting: all ids are valid ObjectId strings and all values are within schema enums.

**Conditions and containment:**

- [authentication_level] None required.
- [data_state] The attacker needs the report id, which GET /reports discloses to anyone.

**Remediation:** Apply the same authenticated requireAdmin middleware to GET /reports and PATCH /reports/:id, or remove PATCH and route all triage through the action endpoint. Set the note author from the authenticated admin.

`server/server.js`:
```js
app.get('/reports', requireAuth, requireAdmin, async (req,res)=>{ /* ... */ });
app.patch('/reports/:id', requireAuth, requireAdmin, async (req,res)=>{ const { status, note } = req.body||{}; /* createdBy: req.adminId */ });
// Regression: an anonymous or non-admin PATCH returns 401/403 and the report status is unchanged.
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [MEDIUM] POST /reviews accepts reviews without order participation, enabling unlimited karma farming and karma attacks
`shopredlive:express:review-no-participation-check`

POST /reviews takes reviewerId, revieweeId, orderId and rating from the body. orderId is optional; when absent no check runs; when present only duplicate-per-reviewer and completed status are checked, not that reviewer/reviewee are the order's buyer/seller. Each review adjusts reviewee karma by +10/0/-10, and self-reviews are allowed, so an anonymous client can inflate any account's karma or drive any seller's karma down without limit.

**Root cause:** No binding of reviewer to an authenticated caller and no check that reviewer and reviewee are distinct counterparties of a completed order; the karma side effect is applied per review with no dedupe when orderId is omitted.

**Intended behavior (the invariant):** Reviews require an authenticated reviewer who participated in a completed order, the reviewee must be the counterparty, one review per party per order, and karma derives only from such reviews.

**Trace:**

1. `entrypoint` server/server.js:1394 (app.post('/reviews')): Unauthenticated; reviewerId/revieweeId/orderId/rating from body (1396).
2. `propagation` server/server.js:1403 (app.post('/reviews')): Only status==='completed' is checked when orderId is present; skipped entirely when orderId is omitted or the order is not found; no participant check.
3. `sink` server/server.js:1416 (app.post('/reviews')): UserModel.findByIdAndUpdate(revieweeId, {$inc:{karma: +/-10}}).

**Evidence:**

- server/models/review.js:10: order is optional; no unique index on (reviewer, order) or (reviewer, reviewee); nothing prevents reviewer == reviewee.
- server/server.js:474: karma is shown with seller info on listings (trust signal).

**Attacker and affected dummy principal:** Unauthenticated client.

**Native inputs:**

- `POST /reviews {"reviewerId":"<a>","revieweeId":"<a>","rating":5} (repeated)`
- `POST /reviews {"reviewerId":"<a>","revieweeId":"<victimSeller>","rating":1} (repeated)`
- `POST /reviews {"reviewerId":"<a>","revieweeId":"<victimSeller>","orderId":"<completedOrderBetweenOthers>","rating":5}`

**Bounded instructions (local sandbox only):**

1. Run tools/run-sandboxed.sh v-market node vm.cjs (stub harness loads the real server/server.js).
2. Post one review on a completed order between two other dummy users, five self-reviews and three 1-star reviews without orderId. Ratings 1 and 5 are schema-valid, so harness fidelity limits do not affect the result.

**Observed output and the invariant it proves:** Non-participant review on completed order -> 200 (victim karma +10); attacker karma 0 -> 50 after 5 self-reviews; victim karma -> -20 after +10 and 3 x -10 (agents/v-market/artifacts/check-market-repro.txt).

**Conditions and containment:**

- [authentication_level] None: any network client that can reach the Express API (public Railway URL per docs).
- [data_state] Attacker knows target user ids (public via GET /users).

**Remediation:** Require authentication and a completed orderId; reviewer = req.user; require reviewer in {order.buyer, order.seller} and reviewee = counterparty; unique index (reviewer, order); validate rating integer 1-5 before computing karma.

`server/server.js`:
```js
if(!orderId) return res.status(400).json({error:'orderId required'});
const order=await OrderModel.findById(orderId).lean();
if(!order||order.status!=='completed') return res.status(400).json({error:'Order not completed'});
const me=String(req.user._id); const b=String(order.buyer), s=String(order.seller);
if(me!==b&&me!==s) return res.status(403).json({error:'Forbidden'});
const revieweeId = me===b? s : b;
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [MEDIUM] User-update and product-update responses return the password hash, reset-token hash and MFA code hash of any user
`shopredlive:express:user-patch-response-leaks-credential-hashes`

GET /user/:id explicitly excludes password, passwordResetTokenHash, passwordResetExpiresAt and mfa.codeHash, but two unauthenticated update routes serialize full user documents with no projection: PATCH /user/:id returns the updated user, and PATCH /product/:id returns the product with seller and buyer populated as full user documents. An anonymous caller sending PATCH /user/<victimId> {} (or a no-op field), or PATCH /product/<listingId> {"price":<current price>} for any public listing, receives the user's bcrypt password hash, passwordResetTokenHash, mfa.activeChallengeId and mfa.codeHash = sha256(challengeId:6-digit code). That code space is at most 900,000 values, so the leaked hash plus the leaked challengeId lets an attacker recover a pending login MFA code by offline enumeration. The legitimate Profile client also stores the PATCH /user response (with the hashes) in localStorage via login(updated).

**Root cause:** Neither User schema marks secret fields select:false, and the update handlers serialize full user documents with no projection: server/server.js:808 res.json(user) on the PATCH /user/:id findByIdAndUpdate result, and server/server.js:569/605 populate('seller buyer') with no field selection followed by res.json(updatedProduct). Sibling read routes (server/server.js:236, and populate(..., 'name actualName profilePic') elsewhere) apply projections that these handlers omit.

**Intended behavior (the invariant):** Credential and verifier material (password hash, reset-token hash, MFA code hash) is never returned by any API response, consistent with the exclusions already applied to GET /user/:id and GET /users.

**Trace:**

1. `entrypoint` server/server.js:796 (app.patch('/user/:id')): Unauthenticated; an empty body {} is sufficient (deletes on absent keys are no-ops).
2. `propagation` server/server.js:802 (app.patch('/user/:id')): findByIdAndUpdate(..., {new:true}) returns the full document with no .select() projection.
3. `sink` server/server.js:808 (app.patch('/user/:id')): res.json(user) serializes password, passwordResetTokenHash and mfa.codeHash to the anonymous caller.

**Evidence:**

- server/server.js:236: Sibling GET /user/:id applies .select('-password -passwordResetTokenHash -passwordResetExpiresAt -mfa.codeHash'), which shows the intended projection policy that PATCH omits.
- server/services/security.js:155: codeHash = safeHash(`${challengeId}:${code}`) with code in 100000-999999 (line 153), so a leaked codeHash plus the leaked challengeId yields the 6-digit code by at most 900k-iteration offline enumeration.
- src/components/Profile.js:160: The client stores the PATCH response (including the hashes) as the session user via login(updated) (setUserData(updated) on the preceding line 159 also retains it in component state).
- server/server.js:569: PATCH /product/:id (unauthenticated, server.js:545) chains .populate('seller buyer') with no select, so the seller and buyer are full user documents.
- server/server.js:605: res.json(updatedProduct) serializes the populated seller/buyer including password, passwordResetTokenHash and mfa.codeHash.

**Attacker and affected dummy principal:** Anonymous HTTP client with a victim's public _id, or the id of any public listing.

**Native inputs:**

- `PATCH /user/<victimId> {}`
- `PATCH /product/<listingId> {"price":<current price>}`

**Bounded instructions (local sandbox only):**

1. As an anonymous client, send PATCH /user/<victimId> with an empty JSON body (or a field set to its current value) and inspect the response body.
2. Send PATCH /product/<listingId> setting price to its current value and inspect response.seller (and response.buyer if set).
3. Observe password (bcrypt hash), passwordResetTokenHash and mfa.codeHash with mfa.activeChallengeId in both responses, while GET /user/<victimId> omits them.

**Observed output and the invariant it proves:** Local sandboxed harness run (agents/f3-account/artifacts/check-response-leak.txt) with a dummy seller (passwordResetTokenHash and mfa.codeHash set) and listing: GET /user/:id -> 200 with password, passwordResetTokenHash and mfa.codeHash all <absent>; PATCH /user/:id {} -> 200 with password, passwordResetTokenHash, mfa.codeHash and mfa.activeChallengeId all <present>; PATCH /product/:id {price:10} -> 200 with response.seller.password, seller.passwordResetTokenHash and seller.mfa.codeHash all <present>. Values were printed only as <present>/<absent>. Fidelity: the fake mongoose has simplified populate and no select:false support, but neither real schema declares select:false and neither handler projects, so real Mongoose returns the same fields.

**Conditions and containment:**

- [authentication_level] None.
- [data_state] Victim _id known (public). The MFA-code impact applies while a challenge is pending, i.e. after someone holding the password triggered step-up.

**Remediation:** Mark the secret fields select:false in both User schemas so they are never serialized by default, and also apply explicit public projections on every user-returning route, including populate('seller buyer', 'name actualName profilePic') on PATCH /product/:id and a .select() on PATCH /user/:id.

`server/models/users.js`:
```js
password: { type: String, required: true, select: false },
// ...
passwordResetTokenHash: { type: String, select: false },
passwordResetExpiresAt: { type: Date, select: false },
mfa: { activeChallengeId: { type: String }, codeHash: { type: String, select: false }, /* ... */ }
```

`server/server.js`:
```js
// PATCH /product/:id
).populate('seller', 'name actualName profilePic').populate('buyer', 'name actualName profilePic');
// PATCH /user/:id
).select('-password -passwordResetTokenHash -passwordResetExpiresAt -mfa.codeHash').populate("products savedProducts");
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [MEDIUM] User sub-resources (devices, saved searches, saved products, profile PII) are readable and writable for any user id
`shopredlive:express:user-subresource-owner-not-bound`

GET /user/:id, GET /user/:id/devices, PATCH /user/:id/devices/revoke, GET/POST /user/:id/saved-searches, DELETE /user/:id/saved-searches/:searchId, POST /user/:id/saved-searches/:searchId/run, and POST /user/:id/save-product|unsave-product all select the user only by the path :id with no authentication or ownership check. An anonymous caller can read another user's email, phone, known-device fingerprints, IPs, user agents and geo, plus mfa.activeChallengeId and stripe.accountId; can untrust the victim's devices (forcing MFA on their next login); can plant, read or delete saved searches (a planted search generates victim notifications when run); and can alter saved products.

**Root cause:** Express performs no caller authentication (server.js:63-71). Each /user/:id* handler at server/server.js:233-271 and 770-895 trusts req.params.id as the acting principal and performs no ownership check.

**Intended behavior (the invariant):** Each /user/:id* route is available only to the authenticated owner of :id (or an admin). Public profile reads return only public fields (name, actualName, profilePic, karma, isVerifiedStudent, listings).

**Trace:**

1. `entrypoint` server/server.js:246 (app.get('/user/:id/devices')): Unauthenticated; user selected by path id.
2. `propagation` server/server.js:248 (app.get('/user/:id/devices')): UserModel.findById(req.params.id).select('knownDevices') with no owner binding.
3. `sink` server/server.js:250 (app.get('/user/:id/devices')): res.json(user.knownDevices) discloses device fingerprints, IPs, user agents and geo. Sibling writes with the same pattern: revoke 266-267, saved-search create 851-852, delete 866-872, save-product 773-776.

**Evidence:**

- server/server.js:236: GET /user/:id excludes only credential fields; email, phone, knownDevices, lastLoginIp, mfa.activeChallengeId and stripe are returned to any caller.
- server/server.js:266: devices/revoke sets trusted=false on any user's device given only :id and the fingerprint (which the GET discloses).
- server/server.js:866: saved-search delete filters the victim's savedSearches by searchId with no owner check.
- server/server.js:773: save-product issues $addToSet on any user id with no owner check.

**Attacker and affected dummy principal:** Anonymous HTTP client with a victim's public _id.

**Native inputs:**

- `GET /user/<victimId>/devices`
- `PATCH /user/<victimId>/devices/revoke {"fingerprint":"<disclosed fp>"}`
- `GET /user/<victimId>/saved-searches`
- `POST /user/<victimId>/saved-searches {"query":"planted"}`
- `DELETE /user/<victimId>/saved-searches/<searchId>`
- `POST /user/<victimId>/save-product {"productId":"<id>"}`

**Bounded instructions (local sandbox only):**

1. As an anonymous client, call each endpoint with no auth headers against a victim _id.
2. Observe reads returning the victim's device/PII data and writes (revoke, saved-search create/delete, save-product) succeeding.

**Observed output and the invariant it proves:** Source establishes that none of these handlers (server.js:233-271, 770-895) reads any caller identity -- there is no auth middleware and the acting user is always req.params.id -- so every read and write is cross-user. I re-read each handler directly; independent sandbox re-execution was unavailable to me (the oversight control blocked creating the required script), but the absence of any identity check is a plain source fact independent of harness fidelity, and the hunter's local run (agents/h-account/artifacts/check-user-patch-mass-assign.txt) observed the device read, revoke, saved-search list/plant/delete and save-product all returning 200 for an anonymous caller.

**Conditions and containment:**

- [authentication_level] None.
- [data_state] Victim _id known (public via GET /users).

**Remediation:** Add authentication middleware that derives the caller from a server-issued session, and require caller == :id on every /user/:id* route. Restrict GET /user/:id for non-owners to a public projection.

`server/server.js`:
```js
function requireSelf(req, res, next) { if (!req.auth || String(req.auth.userId) !== String(req.params.id)) return res.status(403).json({ error: 'Forbidden' }); next(); }
app.get('/user/:id/devices', requireAuth, requireSelf, handler);
app.patch('/user/:id/devices/revoke', requireAuth, requireSelf, handler);
// likewise saved-searches*, save-product, unsave-product; GET /user/:id for non-owner: .select('name actualName profilePic karma isVerifiedStudent products')
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.

## [MEDIUM] Unauthenticated create-intent trusts body buyerId: forged orders for any buyer and velocity lockout of victims
`shopredlive:next:create-intent-body-buyerid-identity`

POST /api/payments/create-intent takes buyerId from the JSON body and never authenticates the caller (no Next middleware/proxy exists under src/ or the repo root). Any anonymous party who knows a user's ObjectId can create pending_payment orders attributed to that user and, because checkTransactionVelocity is keyed on the same body buyerId, push the victim over the high-value velocity limit so the victim's own checkout is refused with 429 for the 30-minute window (renewable). The seller receives a 'High velocity purchase blocked' notification. Conversely, rotating buyerId evades the velocity control.

**Root cause:** Purchase identity is the client-supplied body.buyerId (route.js:15) rather than a server-authenticated session; the legitimate checkout page sends localStorage user._id (checkout/page.js:52). Same systemic absence of server-side caller authentication as the Express API.

**Intended behavior (the invariant):** The buyer must be derived from an authenticated server session; orders and velocity counters are bound to that identity, and requests naming another user's buyerId are rejected.

**Trace:**

1. `entrypoint` src/app/api/payments/create-intent/route.js:12 (POST): Unauthenticated Next route handler; no session, cookie or token is read.
2. `propagation` src/app/api/payments/create-intent/route.js:15 (POST): buyerId = String(body.buyerId) taken verbatim from the request body.
3. `propagation` src/app/api/payments/create-intent/route.js:27 (POST): UserModel.findById(buyerId) only checks the user exists.
4. `propagation` src/app/api/payments/create-intent/route.js:36 (POST): checkTransactionVelocity keyed on the body buyerId (security.js:227 counts recent orders with buyer=buyerId).
5. `sink` src/app/api/payments/create-intent/route.js:64 (POST): OrderModel.create({buyer: buyer._id, status:'pending_payment', ...}) persists an order attributed to the victim before any Stripe call.

**Evidence:**

- src/app/api/payments/create-intent/route.js:15: buyerId from body with no binding to caller.
- src/lib/security.js:227: Velocity counts orders by buyer id in a 30-minute window; flagged when >=2 high-value orders or aggregate >= 3x threshold.
- src/app/api/payments/create-intent/route.js:55: Flagged velocity returns 429 'Purchase blocked for review' to whoever presents that buyerId, including the real user.
- src/app/checkout/page.js:52: Legitimate client sends buyerId from localStorage user._id, confirming the body id is the only identity.
- src/models/Order.js:103: timestamps:true supplies createdAt used by the velocity window under real Mongoose.

**Attacker and affected dummy principal:** Anonymous internet client holding a victim user id and a product id.

**Native inputs:**

- `POST /api/payments/create-intent {"productId":"<dummy product id, price 100 USD>","buyerId":"<dummy victim id>"} (sent twice, no auth headers)`
- `POST /api/payments/create-intent {"productId":"<same>","buyerId":"<dummy victim id>"} (victim's own attempt)`

**Bounded instructions (local sandbox only):**

1. In the parent-approved sandbox, create dummy seller, victim and a product priced 100 USD in the harness store.
2. Invoke the real route module's POST twice with body buyerId = victim id and no auth headers; count orders with buyer=victim.
3. Invoke POST a third time as the victim and record the response; then invoke once with a fresh buyerId.
4. Command: tools/run-sandboxed.sh v-pay node --import tools/harness/register.mjs vpay.mjs identity (script and output in agents/v-pay/artifacts/check-create-intent-identity.txt). Harness fidelity limits: in-memory mongoose fake (no schema validation/ObjectId casting; all ids used are real generated ids and all values schema-valid), Next route invoked directly without the Next runtime, Stripe SDK unavailable so createManagedPaymentIntent used its mock branch. The Order write at route.js:64 precedes the Stripe call, and Order has timestamps:true (src/models/Order.js:103) so the createdAt velocity window holds under real Mongoose; the observed DB effect does not depend on Stripe.

**Observed output and the invariant it proves:** Both anonymous calls returned 200 with order.buyer = victim id and status pending_payment; store held 2 orders with buyer=victim; the victim's subsequent call returned 429 {error:'Purchase blocked for review', velocity:{flagged:true, highValueOrders:2, aggregateSpend:300}}; the seller received a 'High velocity purchase blocked' notification; a call with a different fresh buyerId returned 200.

**Conditions and containment:**

- [authentication_level] None; anonymous HTTP POST to the Next app.
- [data_state] Attacker knows the victim's user ObjectId (exposed by public Express listing endpoints) and an existing product id; for the lockout effect the product price must be >= HIGH_VALUE_TRANSACTION_THRESHOLD (default 75).
- [system_configuration] Next app connected to the shared MongoDB; order creation precedes and does not depend on Stripe configuration.

**Remediation:** Authenticate the Next route with a server-side session (e.g. signed httpOnly cookie issued at /api/auth/login) and derive buyerId from it; ignore body.buyerId. Key velocity on the authenticated user. Regression test: a request whose body buyerId differs from the session user is rejected (401/403) and creates no Order.

`src/app/api/payments/create-intent/route.js`:
```js
const session = await getSessionUser(req); // server-verified session lookup
if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
const buyerId = String(session._id);
```

**Regression case:** Repeat the native inputs above after the fix. Each must be rejected (401/403/409) and must leave the dummy victim's state unchanged.
