# Local Kubernetes cluster (minikube)

Use this to test `k8s/` before we have the VM.

## Prereqs

- Docker Desktop (or another minikube driver)
- `minikube` and `kubectl` (`brew install minikube kubectl`)
- ~4 CPUs / 6 GB RAM free

## Secrets (one time)

```bash
cp k8s/secrets.example.yaml k8s/secrets.yaml   # gitignored
# edit: Mongo user/password (and the matching MONGODB_URI), Stripe test keys,
# SignalHouse key
```

The script applies `k8s/secrets.yaml` before the rest of the manifests. Pods
referencing a missing Secret sit in `CreateContainerConfigError`. After
changing a value: `kubectl apply -f k8s/secrets.yaml` then
`kubectl -n shopredlive rollout restart deploy/backend deploy/frontend`.

Mongo only creates the root user when its volume is empty. If you ran the
cluster before secrets were added, delete the old data first
(`./scripts/k8s-local-down.sh`, then up again).

## Up

```bash
./scripts/k8s-local-up.sh
```

What it does:
1. Starts (or reuses) a minikube profile called `shopredlive` and enables the
   `ingress` addon.
2. Builds `shopredlive-backend:dev` and `shopredlive-frontend:dev` directly
   inside minikube (`minikube image build`), so no registry is needed. The
   manifests use `imagePullPolicy: IfNotPresent` for these tags.
3. `kubectl apply -k k8s/` and waits for the mongo, backend and frontend
   rollouts.

Re-apply after editing manifests only: `SKIP_BUILD=1 ./scripts/k8s-local-up.sh`.

## Poke at it

```bash
kubectl -n shopredlive get pods
kubectl -n shopredlive logs deploy/backend
kubectl -n shopredlive port-forward svc/frontend 3000:3000
kubectl -n shopredlive port-forward svc/backend 8000:8000
```

With both port-forwards running, the app works at http://localhost:3000 only
if the frontend image was built with `NEXT_PUBLIC_BACKEND_URL=http://localhost:8000`
(`API_HOST=localhost:8000 ./scripts/k8s-local-up.sh`). The default build uses
`http://api.shopredlive.local`, which needs the Ingress.

## Persistence check

```bash
kubectl -n shopredlive delete pod -l app=mongo     # data should still be there
kubectl -n shopredlive delete pod -l app=backend   # uploaded images too
```

## Down

```bash
./scripts/k8s-local-down.sh          # delete app objects (PVC data is deleted too)
./scripts/k8s-local-down.sh --purge  # also delete the minikube profile
```

## Ingress (local)

`k8s/ingress.yaml` routes `shopredlive.local` to the frontend and
`api.shopredlive.local` to the backend. Point both names at the cluster:

```bash
# Linux / minikube with a reachable node IP:
echo "$(minikube -p shopredlive ip) shopredlive.local api.shopredlive.local" | sudo tee -a /etc/hosts

# macOS with the docker driver: the node IP isn't reachable, so run
minikube -p shopredlive tunnel          # keep this open
echo "127.0.0.1 shopredlive.local api.shopredlive.local" | sudo tee -a /etc/hosts
```

Then open http://shopredlive.local. Check routing with
`curl -H 'Host: api.shopredlive.local' http://$(minikube -p shopredlive ip)/`
(the backend answers `GET /`).
