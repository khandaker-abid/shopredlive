# Running the stack locally with Docker Compose

```bash
cp .env.example .env      # optional: put real test keys here (gitignored)
docker compose up --build
```

| Service | URL from your machine | Image |
|---|---|---|
| frontend | http://localhost:3000 | built from `Dockerfile.frontend` |
| backend | http://localhost:8000 | built from `server/Dockerfile` |
| mongo | mongodb://localhost:27017/shopredlive | `mongo:7` |

Seed data (from the host, against the containerized Mongo):

```bash
node server/seed_categories.js
```

Notes:

- Mongo data and uploaded images live in the named volumes `mongo-data` and
  `uploads`, so they survive `docker compose down` / `up`. Use
  `docker compose down -v` to wipe them.
- `NEXT_PUBLIC_BACKEND_URL` is a **build arg** because Next.js inlines it into
  the browser bundle. If you change it, rebuild the frontend image
  (`docker compose build frontend`).
- Compose reads `.env` in the repo root for `${VAR}` substitution. Without it
  the Stripe/SignalHouse values fall back to placeholders, so payments and SMS
  won't work but everything else will.

## Next step: running Kubernetes locally

Compose is for quick "do the containers work together" checks. To test the
Kubernetes manifests before we have the VM, run a local cluster
(see `MINIKUBE_VS_K3S.md`):

```bash
brew install minikube kubectl          # or your OS's package manager
minikube start --cpus=4 --memory=6g
minikube addons enable ingress

# Build our images straight into minikube's container runtime so the
# cluster can use them without a registry:
minikube image build -t shopredlive-backend:dev -f server/Dockerfile .
minikube image build -t shopredlive-frontend:dev -f Dockerfile.frontend \
  --build-opt=build-arg=NEXT_PUBLIC_BACKEND_URL=http://api.shopredlive.local .
```

Manifests are coming under `k8s/`; once they land, `kubectl apply -k k8s/`
deploys the same three services into the cluster. Use the `:dev` tags with
`imagePullPolicy: IfNotPresent` so Kubernetes doesn't try to pull them from
Docker Hub.
