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
