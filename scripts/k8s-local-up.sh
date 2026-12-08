#!/usr/bin/env bash
# Spin up a local minikube cluster and deploy ShopRedLive into it.
#
#   ./scripts/k8s-local-up.sh            # start cluster, build images, apply
#   SKIP_BUILD=1 ./scripts/k8s-local-up.sh   # re-apply manifests only
#
# Requires: minikube, kubectl. See docs/deployment/LOCAL_K8S.md.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROFILE="${MINIKUBE_PROFILE:-shopredlive}"
API_HOST="${API_HOST:-api.shopredlive.local}"

for bin in minikube kubectl; do
  command -v "$bin" >/dev/null || { echo "missing: $bin" >&2; exit 1; }
done

if ! minikube status -p "$PROFILE" >/dev/null 2>&1; then
  echo "==> starting minikube profile $PROFILE"
  minikube start -p "$PROFILE" --cpus="${CPUS:-4}" --memory="${MEMORY:-6g}"
fi
minikube profile "$PROFILE" >/dev/null
minikube addons enable ingress -p "$PROFILE"

if [[ -z "${SKIP_BUILD:-}" ]]; then
  echo "==> building images inside minikube"
  minikube -p "$PROFILE" image build -t shopredlive-backend:dev \
    -f server/Dockerfile "$ROOT"
  minikube -p "$PROFILE" image build -t shopredlive-frontend:dev \
    -f Dockerfile.frontend \
    --build-opt="build-arg=NEXT_PUBLIC_BACKEND_URL=http://${API_HOST}" "$ROOT"
fi

echo "==> applying namespace + secrets"
kubectl apply -f "$ROOT/k8s/namespace.yaml"
SECRETS_FILE="${SECRETS_FILE:-$ROOT/k8s/secrets.yaml}"
if [[ -f "$SECRETS_FILE" ]]; then
  kubectl apply -f "$SECRETS_FILE"
elif ! kubectl -n shopredlive get secret shopredlive-secrets >/dev/null 2>&1; then
  echo "No $SECRETS_FILE and no shopredlive-secrets in the cluster." >&2
  echo "  cp k8s/secrets.example.yaml k8s/secrets.yaml  # then fill it in" >&2
  exit 1
fi

echo "==> applying manifests"
kubectl apply -k "$ROOT/k8s"

echo "==> waiting for rollouts"
for d in mongo backend frontend; do
  kubectl -n shopredlive rollout status "deployment/$d" --timeout=180s
done

kubectl -n shopredlive get pods,svc,pvc
echo
echo "Done. Quick check without ingress:"
echo "  kubectl -n shopredlive port-forward svc/frontend 3000:3000"
echo "  kubectl -n shopredlive port-forward svc/backend 8000:8000"
