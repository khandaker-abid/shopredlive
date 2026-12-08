# Proposed: Platform Security

Author: Pranav. **Status: Proposed**, except where marked *in repo*. This is
the cluster-level counterpart to [`security-architecture.md`](security-architecture.md),
which covers the application checks (rate limiting, CAPTCHA, lockout, MFA,
fraud). Here: how secrets reach pods, which pods may talk to which, where TLS
ends, and moving the in-memory security state into a shared Redis.

Builds on [`proposed-vm-k8s.md`](proposed-vm-k8s.md),
[`networking.md`](networking.md) and
[`docs/deployment/K8S_SECRETS_RESEARCH.md`](../deployment/K8S_SECRETS_RESEARCH.md).

![Proposed platform security: TLS ends at Traefik, default-deny NetworkPolicy around the namespace, per-purpose Secrets, shared Redis for rate-limit/CAPTCHA/MFA state, egress only to Stripe and SignalHouse](img/security-platform.png)

Source: [`diagrams/security_platform.py`](diagrams/security_platform.py).

## 1. Secrets into pods

### What's in the repo now

- [`k8s/secrets.example.yaml`](../../k8s/secrets.example.yaml) is a
  placeholder template for one Secret, `shopredlive-secrets`. The real
  `k8s/secrets.yaml` is gitignored and applied by hand before
  `kubectl apply -k k8s/`.
- The Deployments read individual keys with `valueFrom.secretKeyRef`
  ([`k8s/mongo.yaml`](../../k8s/mongo.yaml),
  [`k8s/backend.yaml`](../../k8s/backend.yaml),
  [`k8s/frontend.yaml`](../../k8s/frontend.yaml)):

| Key | mongo | backend | frontend |
|---|:-:|:-:|:-:|
| `MONGO_INITDB_ROOT_USERNAME` / `_PASSWORD` | yes | | |
| `MONGODB_URI` | | yes | yes |
| `STRIPE_SECRET_KEY` | | yes | yes |
| `STRIPE_WEBHOOK_SECRET` | | | yes |
| `SIGNALHOUSE_API_KEY` | | yes | |

`NEXT_PUBLIC_*` values are build args, not Secrets, because they ship to the
browser anyway.

### Proposed additions

```mermaid
flowchart LR
    dev(["Admin laptop<br/>k8s/secrets.yaml (gitignored)"])
    api["k3s API server"]
    etcd[("k3s datastore<br/>--secrets-encryption")]

    subgraph ns["namespace shopredlive"]
      sMongo{{"Secret mongo-root<br/>root user/pass"}}
      sApp{{"Secret app-db<br/>MONGODB_URI (app user)"}}
      sPay{{"Secret payments<br/>Stripe keys, webhook secret"}}
      sMsg{{"Secret messaging<br/>SignalHouse key"}}
      sRedis{{"Secret redis<br/>REDIS_URL"}}
      mongo["mongo pod"]
      be["backend pod"]
      fe["frontend pod"]
      redis["redis pod"]
    end

    dev -->|"kubectl apply -f<br/>(over SSH on the VM)"| api --> etcd
    sMongo -->|env| mongo
    sApp -->|env| be & fe
    sPay -->|env| be & fe
    sMsg -->|env| be
    sRedis -->|env| be & fe & redis

    classDef admin fill:#E3F2FD,stroke:#1565C0,color:#0D47A1,stroke-width:2px
    classDef infra fill:#E0F2F1,stroke:#00695C,color:#004D40,stroke-width:2px
    classDef secret fill:#FFF3E0,stroke:#E65100,color:#BF360C,stroke-width:2px
    classDef pod fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    class dev admin
    class api,etcd infra
    class sMongo,sApp,sPay,sMsg,sRedis secret
    class mongo,be,fe,redis pod
    style ns fill:#FFF8F8,stroke:#F07178,stroke-width:2px
```

1. **Encryption at rest:** start k3s with `--secrets-encryption` so Secret
   values are encrypted in the datastore, not just base64.
2. **Split the single Secret by purpose** so each pod only gets the keys it
   uses (table above), and a leaked env dump from one pod exposes less.
3. **App database user:** create a `shopredlive` user with `readWrite` on the
   `shopredlive` database only, and put *that* in `MONGODB_URI`. The root
   credentials stay with the mongo pod (and admins).
4. **No service-account tokens in app pods:** `automountServiceAccountToken:
   false` on frontend, backend, mongo and redis; none of them call the
   Kubernetes API.
5. **Rotation:** edit `k8s/secrets.yaml`, re-apply, then
   `kubectl rollout restart` (env vars are only read at process start).
   Revisit Sealed Secrets or SOPS if more people need to deploy.

## 2. NetworkPolicies

k3s ships an embedded network policy controller (kube-router's netpol
library), so `NetworkPolicy` objects are enforced on the VM with no extra
CNI. minikube's default network does not enforce them; test with
`minikube start --cni=calico`.

```mermaid
flowchart LR
    traefik["Traefik<br/>(kube-system)"]
    dns["CoreDNS<br/>(kube-system) :53"]
    ext{{"Stripe / SignalHouse<br/>:443"}}

    subgraph ns["namespace shopredlive (default deny)"]
      fe["frontend :3000"]
      be["backend :8000"]
      db[("mongo :27017")]
      rd[("redis :6379")]
      cj["backup CronJob"]
    end

    traefik -->|allow| fe
    traefik -->|allow| be
    fe -->|allow| be
    fe -->|allow| db
    be -->|allow| db
    cj -->|allow| db
    fe -->|allow| rd
    be -->|allow| rd
    fe & be & cj -.->|"egress allow"| dns
    fe & be -.->|"egress allow :443"| ext

    classDef edge fill:#E0F2F1,stroke:#00695C,color:#004D40,stroke-width:2px
    classDef ours fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    classDef data fill:#E8F5E9,stroke:#2E7D32,color:#1B5E20,stroke-width:2px
    classDef ext fill:#F3E5F5,stroke:#6A1B9A,color:#4A148C,stroke-width:2px
    class traefik,dns edge
    class fe,be,cj ours
    class db,rd data
    class ext ext
    style ns fill:#FFF8F8,stroke:#B71C1C,stroke-width:2px,stroke-dasharray:6 4
```

| Policy | Selects | Allows in | Allows out |
|---|---|---|---|
| `default-deny` | all pods | nothing | nothing |
| `allow-dns` | all pods | - | `kube-system` UDP/TCP 53 |
| `frontend` | `app=frontend` | Traefik pods, port 3000 | backend 8000, mongo 27017, redis 6379, 443 to the internet |
| `backend` | `app=backend` | Traefik pods and `app=frontend`, port 8000 | mongo 27017, redis 6379, 443 to the internet |
| `mongo` | `app=mongo` | `app=frontend`, `app=backend`, `app=mongo-backup`, port 27017 | none |
| `redis` | `app=redis` | `app=frontend`, `app=backend`, port 6379 | none |

Example (the two that matter most):

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny
spec:
  podSelector: {}
  policyTypes: [Ingress, Egress]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: mongo
spec:
  podSelector:
    matchLabels: { app: mongo }
  policyTypes: [Ingress]
  ingress:
    - from:
        - podSelector:
            matchExpressions:
              - { key: app, operator: In, values: [frontend, backend, mongo-backup] }
      ports:
        - { protocol: TCP, port: 27017 }
```

Traefik is selected with a `namespaceSelector` on
`kubernetes.io/metadata.name: kube-system` plus a `podSelector` on
`app.kubernetes.io/name: traefik`.

## 3. TLS termination

```mermaid
sequenceDiagram
    autonumber
    actor U as Browser
    participant T as Traefik (websecure :443)
    participant CM as cert-manager
    participant P as frontend / backend pod

    CM->>T: Secret shopredlive-tls (Let's Encrypt cert, auto-renewed)
    U->>T: HTTP :80
    T-->>U: 308 redirect to https
    U->>T: TLS 1.2+ handshake (SNI: site or api host)
    T->>T: terminate TLS, add HSTS header,<br/>set X-Forwarded-For / -Proto
    T->>P: plain HTTP on the cluster network (NetworkPolicy-restricted)
    P-->>T: response
    T-->>U: encrypted response
```

- TLS ends at Traefik; pod-to-pod traffic is plain HTTP inside the node,
  limited by the NetworkPolicies above. (A service mesh for mTLS is not worth
  it for one node.)
- Traefik middleware on both hosts: HTTPS redirect, HSTS
  (`max-age=31536000`), and a request body limit sized for uploads (10 x 5 MB).
- The rate limiter and device fingerprint read the client IP from the first
  `X-Forwarded-For` entry (`getRequestIp()`), so Traefik's `forwardedHeaders`
  should only trust its own hop, so that the first entry it sends is the real
  client address.

## 4. Shared Redis for rate limits, CAPTCHA and MFA state

Today `src/lib/security.js` and `server/services/security.js` each keep three
`Map`s in process memory: `loginRateBuckets`, `captchaChallenges`,
`mfaChallenges`. That means:

- the Next.js and Express processes count rate limits separately;
- a restart (every deploy, every `rollout restart` after a secret change)
  clears all buckets and pending challenges;
- if we ever run 2 frontend replicas, a CAPTCHA issued by one pod can't be
  verified by the other, and each pod has its own rate-limit budget.

Proposal: one `redis:7` Deployment + ClusterIP Service `redis:6379` in the
namespace, password from the `redis` Secret, no persistence (all keys are
short-lived), NetworkPolicy as above. Both security modules use the
[`redis`](https://github.com/redis/node-redis) client with `REDIS_URL`.

| State | Key | Commands | TTL |
|---|---|---|---|
| Rate-limit bucket | `rl:<name>:<ip>:<hash12>` (same key format as now) | `MULTI INCR` + `PEXPIRE NX`, compare to `max` | `windowMs` |
| CAPTCHA challenge | `captcha:<challengeId>` -> `{challenge, purpose, difficulty}` | `SET ... EX 600` on issue, `GETDEL` on verify (single use, atomic) | 10 min |
| MFA challenge | `mfa:<challengeId>` -> `{userId, codeHash, reason}` | `SET ... EX 600`, `GETDEL` on success | 10 min |

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant N1 as frontend pod A
    participant N2 as frontend pod B
    participant R as redis :6379
    participant M as MongoDB

    B->>N1: GET /api/security/captcha?purpose=login
    N1->>R: SET captcha:id {challenge,...} EX 600
    N1-->>B: challenge
    B->>N2: POST /api/auth/login (lands on the other pod)
    N2->>R: MULTI INCR rl:auth-login:ip:hash / PEXPIRE NX
    R-->>N2: count = 3 (shared by every pod)
    N2->>R: GETDEL captcha:id
    R-->>N2: challenge (now deleted)
    N2->>N2: check PoW prefix
    N2->>M: user lookup, lockout, bcrypt
    N2-->>B: ok / mfaRequired
```

Code changes this needs: `checkRateLimit`, `issueCaptchaChallenge`,
`verifyCaptchaChallenge`, `createMfaChallenge` and `verifyMfaChallenge`
become `async`, and their callers in `src/app/api/auth/*`,
`src/app/api/security/captcha/route.js` and `server/server.js` add `await`.
If Redis is unreachable the auth routes should fail closed (return 503)
rather than skip the checks.

## Rollout order

1. `--secrets-encryption` on k3s, split Secrets, app DB user.
2. `default-deny` + `allow-dns`, then the per-app policies one at a time,
   smoke testing after each.
3. TLS (already part of the VM rollout) + HSTS/redirect middleware.
4. Redis Deployment, then switch the security modules over.
