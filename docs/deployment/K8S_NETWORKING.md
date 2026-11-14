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
