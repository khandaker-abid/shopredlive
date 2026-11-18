# Networking

Author: Josh. Network topology for the two ways we run the containers: the
local Docker Compose stack (working now) and the single-node Kubernetes
cluster (planned, manifests not written yet). Background on Service DNS and
the `NEXT_PUBLIC_BACKEND_URL` caveat is in
[`docs/deployment/K8S_NETWORKING.md`](../deployment/K8S_NETWORKING.md); this
doc is the picture version plus the port/URL tables.

![Network topology: Compose network with published ports (bottom) and the planned cluster with Ingress, Services and pods (top)](img/networking.png)

Source: [`diagrams/networking.py`](diagrams/networking.py).

## Who connects to whom

Same five connections in every environment; only the addresses change.

| # | From | To | Variable | Read at |
|---|---|---|---|---|
| 1 | Browser | Next.js | (the site URL) | - |
| 2 | Browser | Express (REST + `/uploads/*`) | `NEXT_PUBLIC_BACKEND_URL` | **build time** (inlined into the JS bundle) |
| 3 | Next.js API routes | Express (`/api/products` proxy) | `BACKEND_URL` | runtime, server side |
| 4 | Next.js API routes | MongoDB | `MONGODB_URI` | runtime, server side |
| 5 | Express | MongoDB | `MONGODB_URI` (default `mongodb://127.0.0.1:27017/shopredlive`) | runtime |

Connection 2 is the odd one: it starts in the user's browser, so it must use
an address that is reachable from *outside* whatever network the containers
are on.

## Local: Docker Compose

`docker compose up --build` ([`docker-compose.yml`](../../docker-compose.yml),
[`LOCAL_DOCKER.md`](../deployment/LOCAL_DOCKER.md)) puts the three containers
on Compose's default bridge network, where each service name is also a DNS
name.

```mermaid
flowchart LR
    subgraph host["Your machine (localhost)"]
      browser(["Browser"])
      p3000(["localhost:3000"])
      p8000(["localhost:8000"])
      p27017(["localhost:27017"])
    end

    subgraph net["Compose default network (bridge)"]
      fe["frontend<br/>Next.js :3000<br/>BACKEND_URL=http://backend:8000"]
      be["backend<br/>Express :8000"]
      db[("mongo<br/>mongo:7 :27017")]
    end

    vol1[("volume mongo-data<br/>/data/db")]
    vol2[("volume uploads<br/>/app/uploads")]

    browser --> p3000 -->|"published 3000:3000"| fe
    browser -->|"NEXT_PUBLIC_BACKEND_URL<br/>http://localhost:8000"| p8000 -->|"published 8000:8000"| be
    p27017 -.->|"published 27017:27017<br/>(Compass / mongosh)"| db
    fe -->|"http://backend:8000"| be
    fe -->|"mongodb://mongo:27017/shopredlive"| db
    be -->|"mongodb://mongo:27017/shopredlive"| db
    db --- vol1
    be --- vol2

    classDef user fill:#E3F2FD,stroke:#1565C0,color:#0D47A1,stroke-width:2px
    classDef port fill:#FFFFFF,stroke:#1565C0,color:#0D47A1,stroke-dasharray:4 3
    classDef ours fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    classDef data fill:#E8F5E9,stroke:#2E7D32,color:#1B5E20,stroke-width:2px
    class browser user
    class p3000,p8000,p27017 port
    class fe,be ours
    class db,vol1,vol2 data
    style host fill:#F5F9FF,stroke:#1565C0,stroke-width:2px
    style net fill:#FFF8F8,stroke:#F07178,stroke-width:2px
```

| Service | Container port | Published on host | Name inside the network | Env |
|---|---|---|---|---|
| `frontend` | 3000 | `3000` | `frontend` | `BACKEND_URL=http://backend:8000`, `MONGODB_URI=mongodb://mongo:27017/shopredlive`, build arg `NEXT_PUBLIC_BACKEND_URL=http://localhost:8000` |
| `backend` | 8000 | `8000` | `backend` | `PORT=8000`, `MONGODB_URI=mongodb://mongo:27017/shopredlive` |
| `mongo` | 27017 | `27017` (dev convenience) | `mongo` | - |

Startup order: `backend` waits for `mongo`'s healthcheck
(`mongosh ... ping`), `frontend` waits for `backend` to start.

## Planned: single-node Kubernetes

From `DEPLOYMENT_PLAN.md` and `K8S_NETWORKING.md`; the `k8s/` manifests are
the next step. Everything lives in the `shopredlive` namespace and talks over
ClusterIP Services. Only the Ingress controller is reachable from outside
(Traefik on k3s, ingress-nginx on minikube, per `MINIKUBE_VS_K3S.md`).

```mermaid
flowchart LR
    browser(["Browser"])

    subgraph node["Node (VM or minikube)"]
      ing{{"Ingress controller<br/>:80 / :443"}}
      subgraph ns["namespace shopredlive"]
        feSvc["Service frontend<br/>ClusterIP :3000"]
        beSvc["Service backend<br/>ClusterIP :8000"]
        dbSvc["Service mongo<br/>ClusterIP :27017"]
        fe["frontend pod<br/>Next.js"]
        be["backend pod<br/>Express"]
        db[("mongo pod")]
        dns["CoreDNS<br/>SERVICE.shopredlive.svc.cluster.local"]
      end
    end

    browser -->|"Host: shopredlive.DOMAIN"| ing
    browser -->|"Host: api.shopredlive.DOMAIN<br/>= NEXT_PUBLIC_BACKEND_URL"| ing
    ing --> feSvc --> fe
    ing --> beSvc --> be
    fe -->|"BACKEND_URL=http://backend:8000"| beSvc
    fe -->|"mongodb://mongo:27017"| dbSvc
    be -->|"mongodb://mongo:27017"| dbSvc --> db
    fe -. lookup .-> dns
    be -. lookup .-> dns

    classDef user fill:#E3F2FD,stroke:#1565C0,color:#0D47A1,stroke-width:2px
    classDef edge fill:#E0F2F1,stroke:#00695C,color:#004D40,stroke-width:2px
    classDef svc fill:#FFFFFF,stroke:#B71C1C,color:#7F0000,stroke-dasharray:4 3
    classDef ours fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    classDef data fill:#E8F5E9,stroke:#2E7D32,color:#1B5E20,stroke-width:2px
    classDef infra fill:#F5F7F8,stroke:#455A64,color:#263238
    class browser user
    class ing edge
    class feSvc,beSvc,dbSvc svc
    class fe,be ours
    class db data
    class dns infra
    style node fill:#FAFAFA,stroke:#455A64,stroke-width:2px
    style ns fill:#FFF8F8,stroke:#F07178,stroke-width:2px
```

| Service | Type | Port | In-cluster URL | Exposed via |
|---|---|---|---|---|
| `frontend` | ClusterIP | 3000 | `http://frontend:3000` | Ingress, site host |
| `backend` | ClusterIP | 8000 | `http://backend:8000` | Ingress, `api.` host |
| `mongo` | ClusterIP | 27017 | `mongodb://mongo:27017/shopredlive` | not exposed |

## Compose vs cluster, side by side

| Setting | Laptop (`npm run dev:all`) | Docker Compose | Kubernetes (planned) |
|---|---|---|---|
| `NEXT_PUBLIC_BACKEND_URL` (browser, build time) | `http://localhost:8000` | `http://localhost:8000` | public API host, e.g. `http://api.shopredlive.local` |
| `BACKEND_URL` (Next.js server) | `http://localhost:8000` | `http://backend:8000` | `http://backend:8000` |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/shopredlive` | `mongodb://mongo:27017/shopredlive` | `mongodb://mongo:27017/shopredlive` (+ credentials) |
| Name resolution | localhost | Docker embedded DNS | CoreDNS |
| What's reachable from outside | everything on localhost | the three published ports | only the Ingress (80/443) |

The rule that falls out of this: anything prefixed `NEXT_PUBLIC_` is a public
address and gets baked into the image; everything else is an internal service
name read at runtime.
