# How the pieces talk to each other in Kubernetes

Author: Josh. Notes from reading the Kubernetes Service / DNS docs and mapping
them onto ShopRedLive.

## Who calls whom

| Caller | Callee | How (today, local dev) | Where in the code |
|---|---|---|---|
| Browser | Next.js | `http://localhost:3000` | - |
| Browser | Express | `NEXT_PUBLIC_BACKEND_URL` | `src/components/*.js`, `src/app/*/page.js` |
| Next.js API routes (server side) | Express | `BACKEND_URL` | `src/app/api/products/route.js`, `src/app/api/products/[id]/route.js` |
| Next.js API routes (server side) | MongoDB | `MONGODB_URI` | `src/lib/mongodb.js` (auth, payments, stripe webhook routes) |
| Express | MongoDB | `MONGODB_URI` | `server/server.js` |
| Browser | uploaded images | `NEXT_PUBLIC_BACKEND_URL` + `/uploads/...` | served by Express `express.static` |

So the frontend pod needs to reach **both** the backend and MongoDB, not just
the backend.

## Services and cluster DNS

Each Deployment gets a Service with a stable name. CoreDNS gives every Service
a DNS name:

```
<service>.<namespace>.svc.cluster.local
```

Pods in the same namespace can use just `<service>`. With everything in the
`shopredlive` namespace:

| Service | Type | Port | In-cluster URL |
|---|---|---|---|
| `frontend` | ClusterIP | 3000 | `http://frontend:3000` |
| `backend` | ClusterIP | 8000 | `http://backend:8000` |
| `mongo` | ClusterIP | 27017 | `mongodb://mongo:27017/shopredlive` |

ClusterIP Services are only reachable from inside the cluster, which is what we
want for Mongo. Frontend and backend get exposed to the outside through an
Ingress (later), not by making the Services NodePort/LoadBalancer.

Env vars per pod:

- backend: `MONGODB_URI=mongodb://mongo:27017/shopredlive`, `PORT=8000`
- frontend: `BACKEND_URL=http://backend:8000`,
  `MONGODB_URI=mongodb://mongo:27017/shopredlive`

Same idea as Docker Compose, where the service name (`mongo`, `backend`) is
also the hostname.

## Caveat: `NEXT_PUBLIC_BACKEND_URL` is build-time, not runtime

Next.js replaces `process.env.NEXT_PUBLIC_*` with literal strings when it
builds the client bundle. That has two consequences for us:

1. **Setting it in the pod's `env:` does nothing for the browser.** Client
   components (`SellForm`, `ProductCard`, `ProductDetail`, ...) will keep
   whatever value the image was built with (or the `http://localhost:8000`
   fallback if it wasn't set). It has to be passed as a Docker build arg
   (`Dockerfile.frontend` does `ARG NEXT_PUBLIC_BACKEND_URL`).
2. **It must be a URL the user's browser can reach**, i.e. the public Ingress
   host for the API (e.g. `http://api.shopredlive.local`), never
   `http://backend:8000`. Cluster DNS names only resolve inside the cluster.

`BACKEND_URL` (no `NEXT_PUBLIC_` prefix) is the opposite: it is only read on
the server (Next.js API routes), at runtime, so it *can* and *should* be the
in-cluster `http://backend:8000`.

Practical upshot: one frontend image per environment (local cluster vs VM),
built with that environment's public API URL. If that gets annoying, options
are (a) serve the API under the same host via an Ingress path so the browser
can use a relative URL, or (b) add a Next.js rewrite that proxies `/backend/*`
to `BACKEND_URL` at runtime. Both need small frontend code changes, so not
doing that yet.
