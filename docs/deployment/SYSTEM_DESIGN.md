# ShopRedLive System Design: Docker + Kubernetes

How ShopRedLive is packaged and run on a single-node Kubernetes cluster
(minikube on laptops, k3s on the VM). Background and decisions are in
`DEPLOYMENT_PLAN.md`; networking details in `K8S_NETWORKING.md`.
Architecture docs and diagrams for the whole system (current and proposed)
are indexed in [`docs/architecture/README.md`](../architecture/README.md).

## Overview

```mermaid
flowchart TB
    user([Student's browser])

    subgraph vm["VM / local machine"]
      subgraph k8s["Kubernetes cluster (single node)"]
        ingress["Ingress controller<br/>(Traefik on k3s, nginx on minikube)"]

        subgraph ns["namespace: shopredlive"]
          feSvc["Service frontend<br/>ClusterIP :3000"]
          beSvc["Service backend<br/>ClusterIP :8000"]
          dbSvc["Service mongo<br/>ClusterIP :27017"]

          fe["Deployment frontend<br/>Next.js (next start)"]
          be["Deployment backend<br/>Express (server/server.js)"]
          db["Deployment mongo<br/>mongo:7"]

          upPvc[("PVC uploads<br/>/app/uploads")]
          dbPvc[("PVC mongo-data<br/>/data/db")]
          sec{{"Secret shopredlive-secrets<br/>Mongo creds, Stripe, SignalHouse"}}
        end
      end
    end

    stripe[(Stripe API)]
    sh[(SignalHouse API)]

    user -- "shopredlive.local" --> ingress
    user -- "api.shopredlive.local<br/>(NEXT_PUBLIC_BACKEND_URL)" --> ingress
    ingress --> feSvc --> fe
    ingress --> beSvc --> be
    fe -- "BACKEND_URL=http://backend:8000" --> beSvc
    fe -- "MONGODB_URI" --> dbSvc
    be -- "MONGODB_URI" --> dbSvc --> db
    be --- upPvc
    db --- dbPvc
    sec -. env .-> fe
    sec -. env .-> be
    be --> stripe
    fe --> stripe
    be --> sh
```

## Docker

| Image | Dockerfile | Build context | Port | Notes |
|---|---|---|---|---|
| `shopredlive-frontend` | `Dockerfile.frontend` | repo root | 3000 | Multi-stage; `NEXT_PUBLIC_*` passed as build args |
| `shopredlive-backend` | `server/Dockerfile` | repo root | 8000 | Uses root `package.json` deps; writes uploads to `/app/uploads` |
| `mongo:7` | (official) | - | 27017 | Data in `/data/db` |

Both custom images run as the non-root `node` user. `.dockerignore` keeps
`node_modules`, `.next`, `.git`, `uploads/`, and every `.env*` file except
`.env.example` out of the build context so no secrets end up in a layer.

For local "do they work together" testing, `docker-compose.yml` runs the same
three containers on a Compose network (see `LOCAL_DOCKER.md`).

## Kubernetes objects

| Object | Name | Purpose |
|---|---|---|
| Namespace | `shopredlive` | Groups everything |
| Deployment + Service | `frontend` | Next.js pages and API routes |
| Deployment + Service | `backend` | Express API, uploads |
| Deployment + Service | `mongo` | Database (1 replica, `Recreate` strategy) |
| PersistentVolumeClaim | `mongo-data` | Mongo data survives pod restarts |
| PersistentVolumeClaim | `uploads` | Product images survive pod restarts |
| Secret | `shopredlive-secrets` | DB credentials, Stripe + SignalHouse keys |
| Ingress | `shopredlive` | Host-based routing from outside the cluster |

Manifests live in `k8s/` and are applied with `kubectl apply -k k8s/`.

## Networking

- **Outside to inside:** only the Ingress is exposed (ports 80/443 on the
  node). It routes by host: the site host goes to `frontend:3000`, the API host
  goes to `backend:8000`.
- **Inside:** pods talk to each other through ClusterIP Services by name
  (`backend`, `mongo`), resolved by CoreDNS.
- **MongoDB is never exposed** outside the cluster.
- **Browser to API** uses `NEXT_PUBLIC_BACKEND_URL`, which is baked in at
  image build time, so it must be the public API host.

## Storage

The cluster's default StorageClass satisfies the PVCs (hostPath on minikube,
local-path-provisioner on k3s). On a single node that means data lives on the
VM's disk, so VM backups (or a `mongodump` cron) are still needed.

## Health checks

| Component | Readiness | Liveness |
|---|---|---|
| frontend | `GET /` :3000 | `GET /` :3000 |
| backend | `GET /` :8000 | `GET /` :8000 |
| mongo | `mongosh ... ping` | TCP :27017 |

## Known limitations / future work

- Single node, single replica of everything: no HA. Backend can't scale past 1
  replica while uploads are on a ReadWriteOnce volume; moving images to object
  storage removes that constraint.
- Mongo as a Deployment is fine for one replica; a StatefulSet (or Atlas) is
  the next step if we need a replica set.
- TLS: add cert-manager + Let's Encrypt once the VM has a public hostname.
