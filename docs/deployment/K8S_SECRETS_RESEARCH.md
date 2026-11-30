# Research: Kubernetes Secrets for DB credentials and API keys

What we need to keep out of git and out of images:

| Value | Used by | Read in |
|---|---|---|
| MongoDB username / password (and the full `MONGODB_URI` built from them) | backend, frontend, mongo | `server/server.js`, `src/lib/mongodb.js` |
| `STRIPE_SECRET_KEY` | backend, frontend | `server/services/stripe.js`, `src/lib/stripe.js` |
| `STRIPE_WEBHOOK_SECRET` | frontend | `src/app/api/stripe/webhook/route.js` |
| `SIGNALHOUSE_API_KEY` | backend | `server/services/signalhouse.js` |

`NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` is public by design (it ships in the
browser bundle) so it is a build arg, not a Secret.

## What a Secret is (and isn't)

- A `Secret` is a namespaced object holding key/value pairs. Values in `data`
  are **base64-encoded, not encrypted**; `stringData` lets you write plain
  text and the API server encodes it.
- Anyone who can `get secrets` in the namespace (or exec into a pod that uses
  it) can read the values. Keep RBAC tight; on our single-node cluster that's
  basically "whoever has the kubeconfig".
- By default Secrets are stored unencrypted in the cluster datastore. k3s can
  turn on encryption at rest with `--secrets-encryption`; worth enabling on
  the VM.

## Getting Secrets into pods

1. **Single keys as env vars** with `valueFrom.secretKeyRef`. Explicit; good
   when a container needs only some keys.
2. **Whole Secret as env vars** with `envFrom.secretRef`. Less YAML; every key
   becomes an env var, so key names must be valid env var names.
3. **Mounted as files** (volume). Updates propagate to the files without a pod
   restart, but our code reads `process.env`, so env vars fit better.

Env vars are read once at process start: after changing a Secret, restart the
pods (`kubectl rollout restart deploy/backend`).

## Creating them without committing them

Options considered:

- `kubectl create secret generic shopredlive-secrets --from-env-file=...`
  from a local, gitignored file. Simple, but nothing in git documents the
  shape.
- **A committed template** (`k8s/secrets.example.yaml`) with placeholder
  values that people copy to a gitignored `k8s/secrets.yaml` and fill in.
  Documents the required keys; easy to apply. **We'll do this.**
- Sealed Secrets / SOPS / External Secrets Operator: let you commit encrypted
  secrets or pull from a vault. Overkill for one VM right now; revisit later.

## MongoDB credentials

The official `mongo` image creates a root user on first start from
`MONGO_INITDB_ROOT_USERNAME` / `MONGO_INITDB_ROOT_PASSWORD` (only when
`/data/db` is empty). Plan:

- Put the username/password in the Secret and feed them to the mongo pod.
- Put a matching `MONGODB_URI`
  (`mongodb://<user>:<pass>@mongo:27017/shopredlive?authSource=admin`) in the
  same Secret for backend and frontend.
- Existing local volumes created without auth won't pick up the new user;
  delete the PVC (dev only) or create the user manually.
