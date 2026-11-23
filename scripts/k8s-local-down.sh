#!/usr/bin/env bash
# Tear down the local deployment. Pass --purge to delete the minikube profile
# (and with it all Mongo data / uploads).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROFILE="${MINIKUBE_PROFILE:-shopredlive}"

kubectl delete -k "$ROOT/k8s" --ignore-not-found
if [[ "${1:-}" == "--purge" ]]; then
  minikube delete -p "$PROFILE"
fi
