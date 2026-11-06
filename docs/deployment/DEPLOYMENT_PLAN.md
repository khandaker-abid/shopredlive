# ShopRedLive Deployment Plan (Fall 2026)

Owner: Pranav. Status: planning.

ShopRedLive currently only runs on our laptops (`npm run dev:all` + a local
`mongod`). This semester's goal is to get it running somewhere other students
can actually use it. This doc compares the options and records what we decided.

## Option A: Managed setup (Vercel + Railway + MongoDB Atlas)

This is what `docs/DEPLOYMENT.md` already describes.

| Piece | Service | Notes |
|---|---|---|
| Next.js frontend (`src/`, :3000) | Vercel | Zero config for Next.js, API routes become serverless functions |
| Express API (`server/server.js`, :8000) | Railway | Needs a Railway Volume for uploaded images |
| MongoDB | Atlas M0 (free tier) | 512 MB storage cap, shared cluster |

Pros:
- Fastest path to a public URL; almost no ops work.
- TLS, domains, and deploy-on-push come for free.

Cons:
- Three separate dashboards / accounts to manage, and free tiers change often
  (Railway no longer has a real free tier).
- Our Next.js API routes open their own Mongo connections (`src/lib/mongodb.js`),
  which is a poor fit for serverless (connection churn against an M0 cluster).
- We learn very little about how the system is actually put together, and the
  VIP team wants hands-on infrastructure experience.
- Vendor lock-in on things like Railway volumes.

## Option B: Self-hosting on a VM

Run everything ourselves on a single VM (we are requesting one through the
department).

Pros:
- One place for everything: frontend, API, database, uploaded images.
- Full control over networking, storage, and secrets.
- Good learning value; the same setup can scale to more nodes later.
- No surprise bills.

Cons:
- We own uptime, backups, TLS, and upgrades.
- More up-front work before anything is public.
- Depends on getting VM access (not granted yet).

## Decision

**Start self-hosted, with Kubernetes on a single VM.** Plain Docker Compose on
the VM would also work, but Kubernetes gives us health checks / restarts,
Ingress routing, Secrets, and persistent volumes in a standard way, and we can
grow to more nodes later without redoing everything. We keep the managed setup
in `docs/DEPLOYMENT.md` as a fallback if VM access falls through.

## Containers

Plan for the first round of images:

- **Frontend image**: Next.js app (`src/`, `public/`, `next.config.js`), built
  with `npm run build` and run with `next start` on port 3000.
- **Backend image**: Express API (`server/`), run with `node server/server.js`
  on port 8000.
- **MongoDB**: use the official `mongo` image, no custom build.

Before touching Kubernetes we add a **Docker Compose** file that runs all three
together, so anyone on the team can test the containers locally with one
command (`docker compose up --build`).

Things to watch for while writing the Dockerfiles:

- `npm ci` fails on a clean checkout with `ERESOLVE` because
  `@stripe/react-stripe-js@2` declares a peer of React <= 18 and we are on
  React 19. Images need `npm ci --legacy-peer-deps` until that package is
  upgraded.
- `server/package.json` does not list `multer` or `stripe`. The backend only
  works today because Node resolves them from the root `node_modules`. The
  backend image therefore has to install from the root `package.json` /
  `package-lock.json` (or we fix `server/package.json` later).

## Code that must change before deploying

Checked against `main` (`b7eaa9f`):

1. **MongoDB URL is hardcoded.** *(Done 11/4: now `process.env.MONGODB_URI` with the old value as default.)* `server/server.js` lines 82-83:
   ```js
   const mongoDB = 'mongodb://127.0.0.1:27017/shopredlive';
   mongoose.connect(mongoDB);
   ```
   Inside a container `127.0.0.1` is the container itself, not the database.
   This needs to come from an env var (`MONGODB_URI`), keeping the current
   value as the default for local dev. Note `docs/DEPLOYMENT.md` already claims
   the server reads `MONGODB_URI`; it doesn't yet. The Next.js side
   (`src/lib/mongodb.js` line 3) already does read `MONGODB_URI`.
2. **Port is hardcoded.** *(Done 11/4: now `process.env.PORT`, default 8000.)* `server/server.js` line 64 (`const port = 8000;`)
   and line 78 (the `app.listen` log message). Should read `PORT` with 8000 as
   the default.
3. **Product images are saved to local disk.** `server/server.js` lines 38-49
   set up `multer.diskStorage` writing to `path.join(__dirname, '../uploads')`
   (the repo-root `uploads/` folder), and `POST /upload` (line 741) returns
   `/uploads/<file>` URLs that are served by `express.static` (line 71).
   In a container that folder is part of the container's writable layer, so
   **every uploaded image is lost when the container restarts or is
   rescheduled.** Short term: mount a persistent volume at `/app/uploads`.
   Longer term: object storage (S3-compatible / MinIO).
   (The `images/` folder in the repo is just a placeholder; nothing writes to
   it.)
4. **Secrets come from env only.** `STRIPE_SECRET_KEY`
   (`server/services/stripe.js`, `src/lib/stripe.js`), `STRIPE_WEBHOOK_SECRET`
   (`src/app/api/stripe/webhook/route.js`) and `SIGNALHOUSE_API_KEY`
   (`server/services/signalhouse.js`) are already read from the environment,
   which is what we want. They just need to be injected safely in the cluster.
5. **Browser-side backend URL is build-time.** Components use
   `process.env.NEXT_PUBLIC_BACKEND_URL` (e.g. `src/components/SellForm.js`),
   which Next.js inlines at build time. The frontend image has to be built
   with the public URL of the API, not an internal cluster address.

## Planned cluster

Single-node Kubernetes cluster on the VM.

```
                Internet / campus network
                          |
                  Ingress controller (:80/:443)
                   /                     \
      host shopredlive.<domain>   host api.shopredlive.<domain>
                 |                          |
   Service frontend (:3000)       Service backend (:8000)
                 |                          |
   Deployment frontend            Deployment backend ---- PVC uploads
   (Next.js pages + API routes)   (Express API)
                 \                          /
                  Service mongo (:27017, ClusterIP only)
                            |
                  Deployment mongo ---- PVC mongo-data
```

- **One node** to start. Everything runs in a `shopredlive` namespace.
- **Ingress** is the only thing exposed outside the cluster. It routes the site
  host to the frontend and the API host to the backend. MongoDB is never
  exposed.
- **Secrets**: Stripe keys (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`), the
  SignalHouse key (`SIGNALHOUSE_API_KEY`) and the MongoDB credentials /
  connection string go in Kubernetes Secrets and are injected as env vars.
  Nothing real gets committed; we commit a template with placeholders.
- **Health checks**: readiness and liveness probes on each Deployment.
  Backend: `GET /` on :8000 (returns 200). Frontend: `GET /` on :3000. Mongo:
  `mongosh --eval "db.adminCommand('ping')"` or a TCP check on 27017.
- **Persistent storage**: one PersistentVolumeClaim for MongoDB's `/data/db`
  and one for the backend's `/app/uploads` so product images survive pod
  restarts (see item 3 above).

## Rough timeline

| When | What |
|---|---|
| September | This plan; pick a local Kubernetes distro |
| Early Nov | Env vars in `server.js`, backend + frontend Dockerfiles, Compose |
| Mid Nov | Kubernetes manifests, PVCs, local cluster script, system design doc |
| Early Dec | Ingress, Secrets, VM deployment steps (pending VM access) |

## Making it more niche

Beyond deployment, the team talked about what makes ShopRedLive more than a
generic Craigslist clone for SBU.

Already in the app:
- **SBU-only sign-up.** `src/app/signup/page.js` (line 25) and
  `src/app/api/auth/register/route.js` (line 10) check for a
  `@stonybrook.edu` / `*.stonybrook.edu` email for verified student status.
- **Campus meetup map.** `src/components/CampusMap.js` lets buyers and sellers
  pick a campus area (Main, South, East, West, HSC) for meetups, and orders
  carry a `meetup` field with a `pending_meetup` status.

Main missing feature:
- **Club storefronts.** Several clubs have asked for a page where the club
  (not an individual student) can sell merch, bake-sale items, event tickets,
  etc. Needs: a club/organization entity with multiple managers, a public
  storefront page listing the club's products, and payouts to the club's
  Stripe account rather than a personal one.

Other ideas:
- **Move-in / move-out listings.** A seasonal category or landing page around
  move-in (August) and move-out (May) for furniture, mini-fridges, etc.
- **Textbook listings.** Let sellers tag a listing with a course code
  (e.g. CSE 316) so buyers can search by class.
- **Suggested meetup spots.** Use the campus map to suggest specific, safe,
  public meetup spots (SAC, library, Union) based on where buyer and seller
  are, instead of just a campus area.
