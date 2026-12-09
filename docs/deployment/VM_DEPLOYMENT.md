# Deploying ShopRedLive to the VM (k3s)

Author: Josh.

> **Status: still waiting on VM access.** Everything below has been worked out
> against the local minikube cluster; the k3s-specific steps are from the k3s
> docs and haven't been run on the real VM yet. Update this file once we have
> the box.

## 0. What we need from the department

- [ ] SSH access to the VM (Ubuntu 22.04/24.04 LTS preferred)
- [ ] At least 2 vCPU / 4 GB RAM / 30 GB disk
- [ ] Inbound ports 80 and 443 open (and 22 for SSH)
- [ ] A hostname (ideally two: site + `api.` subdomain) pointing at the VM

## 1. Install k3s

```bash
curl -sfL https://get.k3s.io | sh -
sudo k3s kubectl get nodes          # should show one Ready node

# use kubectl as a normal user
mkdir -p ~/.kube
sudo cp /etc/rancher/k3s/k3s.yaml ~/.kube/config
sudo chown "$USER" ~/.kube/config
```

k3s ships Traefik (ingress on 80/443) and local-path-provisioner (default
StorageClass), so `k8s/ingress.yaml` and our PVCs work without extra setup.

## 2. Get the code and build images

```bash
git clone <repo-url> shopredlive && cd shopredlive
sudo apt-get install -y docker.io   # only needed to build images

PUBLIC_API=http://api.<vm-hostname>
docker build -f server/Dockerfile -t shopredlive-backend:dev .
docker build -f Dockerfile.frontend \
  --build-arg NEXT_PUBLIC_BACKEND_URL="$PUBLIC_API" \
  -t shopredlive-frontend:dev .

# k3s uses containerd, not Docker: import the images
docker save shopredlive-backend:dev shopredlive-frontend:dev | sudo k3s ctr images import -
```

(Later: push to a registry such as GHCR instead of building on the VM.)

## 3. Point the Ingress at the real hostnames

Edit the two `host:` values in `k8s/ingress.yaml` (`shopredlive.local`,
`api.shopredlive.local`) to the VM's hostnames. `NEXT_PUBLIC_BACKEND_URL` in
step 2 must match the API host.

## 4. Secrets

Create the real Secret on the VM only; never commit it.

```bash
cp k8s/secrets.example.yaml k8s/secrets.yaml      # gitignored
chmod 600 k8s/secrets.yaml
# fill in: a strong Mongo password (same one in MONGODB_URI), live/test Stripe
# keys, the Stripe webhook secret from step 7, SignalHouse key
```

## 5. Deploy

```bash
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/secrets.yaml
kubectl apply -k k8s/
kubectl -n shopredlive rollout status deploy/mongo
kubectl -n shopredlive rollout status deploy/backend
kubectl -n shopredlive rollout status deploy/frontend
kubectl -n shopredlive get pods,svc,pvc,ingress
```

## 6. Smoke test

```bash
curl -i http://api.<vm-hostname>/          # backend GET / -> 200
curl -I http://<vm-hostname>/              # frontend -> 200
```

Then in a browser: sign up with an `@stonybrook.edu` email, create a listing
with a photo, restart the backend pod, and confirm the photo still loads.

## 7. Stripe webhook

Add `https://<vm-hostname>/api/stripe/webhook` in the Stripe dashboard (same
events as `docs/DEPLOYMENT.md`), put the signing secret in `STRIPE_WEBHOOK_SECRET`
in `k8s/secrets.yaml`, re-apply it and restart the frontend.

## Updating

```bash
git pull
# rebuild + re-import the changed image(s) (step 2), then:
kubectl -n shopredlive rollout restart deploy/backend deploy/frontend
```

Rotating a key: edit `k8s/secrets.yaml`, `kubectl apply -f k8s/secrets.yaml`,
then the same `rollout restart` (env vars are only read at container start).

## Still to do on the VM

- TLS (cert-manager + Let's Encrypt, or Traefik's built-in ACME)
- Nightly `mongodump` backup + copy of the `uploads` volume
- k3s `--secrets-encryption`
