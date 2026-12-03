# Proposed: VM + k3s Architecture

Author: Pranav. **Status: Proposed.** This is the target production layout
for when the department VM comes through. The app manifests in `k8s/`
(namespace, mongo, backend, frontend) already run on minikube; everything
specific to the VM below (firewall, Traefik routing, TLS, backups, Mongo
auth) is design only.

Builds on: [`docs/deployment/DEPLOYMENT_PLAN.md`](../deployment/DEPLOYMENT_PLAN.md)
(why self-host), [`MINIKUBE_VS_K3S.md`](../deployment/MINIKUBE_VS_K3S.md)
(why k3s on the VM), [`SYSTEM_DESIGN.md`](../deployment/SYSTEM_DESIGN.md)
(the Kubernetes objects), [`networking.md`](networking.md) (Service DNS and
`NEXT_PUBLIC_BACKEND_URL`).

## Goals

- One VM, one k3s node, everything for ShopRedLive on it.
- Only ports 80/443 (and SSH) reachable from outside; MongoDB never exposed.
- HTTPS for both the site and the API with automatically renewed
  certificates.
- Data (MongoDB + uploaded images) survives pod restarts and upgrades, and is
  backed up off the VM.
- Same manifests as the local minikube cluster, with environment-specific
  values kept to the Ingress hosts, the Secret, and the frontend build arg.

## Overview

![Proposed: internet -> firewall -> Traefik -> Ingress -> frontend/backend/mongo in namespace shopredlive, with cert-manager TLS, PVCs on local-path and nightly backups off the VM](img/proposed-vm-k8s.png)

Source: [`diagrams/proposed_vm_k8s.py`](diagrams/proposed_vm_k8s.py). Mermaid
version:

```mermaid
flowchart TB
    user(["Student browser"])
    dns[/"DNS<br/>shopredlive.DOMAIN<br/>api.shopredlive.DOMAIN"/]
    le{{"Let's Encrypt<br/>ACME HTTP-01"}}
    stripe{{"Stripe API"}}
    sh{{"SignalHouse API"}}
    offsite[("Off-VM backup target")]

    subgraph vm["Department VM (Ubuntu LTS)"]
      fw["Firewall<br/>allow 22 (campus only), 80, 443<br/>deny everything else"]
      subgraph k3s["k3s single node"]
        traefik["Traefik (bundled)<br/>ServiceLB :80/:443"]
        subgraph cm["namespace cert-manager"]
          certm["cert-manager<br/>ClusterIssuer letsencrypt"]
        end
        subgraph ns["namespace shopredlive"]
          ing["Ingress shopredlive<br/>TLS secret shopredlive-tls"]
          fe["frontend<br/>Deployment + Service :3000"]
          be["backend<br/>Deployment + Service :8000"]
          db[("mongo<br/>Deployment + Service :27017")]
          pvcDb[("PVC mongo-data 5Gi")]
          pvcUp[("PVC uploads 2Gi")]
          pvcBk[("PVC backups")]
          cron["CronJob mongo-backup<br/>nightly mongodump"]
          sec{{"Secret<br/>Mongo creds, Stripe, SignalHouse"}}
        end
        lp["local-path-provisioner<br/>/var/lib/rancher/k3s/storage"]
      end
    end

    user --> dns --> fw --> traefik
    traefik --> ing
    ing -->|"shopredlive.DOMAIN"| fe
    ing -->|"api.shopredlive.DOMAIN"| be
    certm -. "issues cert" .-> ing
    le <-. "HTTP-01 challenge" .-> certm
    fe --> be
    fe --> db
    be --> db
    db --- pvcDb
    be --- pvcUp
    cron --> db
    cron --- pvcBk
    pvcDb & pvcUp & pvcBk -.-> lp
    pvcBk -. "rsync / rclone" .-> offsite
    sec -. env .-> fe & be & db
    be --> sh
    fe --> stripe
    be --> stripe

    classDef user fill:#E3F2FD,stroke:#1565C0,color:#0D47A1,stroke-width:2px
    classDef edge fill:#E0F2F1,stroke:#00695C,color:#004D40,stroke-width:2px
    classDef ours fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    classDef data fill:#E8F5E9,stroke:#2E7D32,color:#1B5E20,stroke-width:2px
    classDef sec fill:#FFF3E0,stroke:#E65100,color:#BF360C,stroke-width:2px
    classDef ext fill:#F3E5F5,stroke:#6A1B9A,color:#4A148C,stroke-width:2px
    class user,dns user
    class traefik,ing edge
    class fe,be,cron ours
    class db,pvcDb,pvcUp,pvcBk,lp,offsite data
    class fw,certm,sec sec
    class le,stripe,sh ext
    style vm fill:#FAFAFA,stroke:#455A64,stroke-width:2px
    style k3s fill:#F5FBFA,stroke:#00695C,stroke-width:2px
    style ns fill:#FFF8F8,stroke:#F07178,stroke-width:2px
    style cm fill:#FFFBF5,stroke:#E65100,stroke-width:1px
```

The same layout as a PlantUML deployment diagram (matches the
`docs/UML/` convention):
[`docs/UML/deployment/src/shopredlive-vm-k3s.puml`](../UML/deployment/src/shopredlive-vm-k3s.puml).

## Components

### VM

| Item | Proposal |
|---|---|
| OS | Ubuntu 22.04/24.04 LTS, unattended security upgrades on |
| Size | 2 vCPU / 4 GB RAM / 30+ GB disk (current requests across the three pods are ~300m CPU / ~650 Mi; limits ~2.3 Gi) |
| Access | SSH keys only, password auth off, SSH limited to the campus network / VPN |
| Hostname | Two DNS names pointing at the VM: the site and an `api.` subdomain |

### Firewall

Two layers: whatever the department puts in front of the VM, plus `ufw` on
the VM itself.

| Port | Allow from | Why |
|---|---|---|
| 22/tcp | campus / VPN ranges | admin SSH |
| 80/tcp | anywhere | HTTP -> HTTPS redirect, ACME HTTP-01 challenges |
| 443/tcp | anywhere | the app |
| 6443/tcp | **closed** | k3s API server; we use `kubectl` over SSH on the box instead |
| 27017, 3000, 8000, 10250 | **closed** | all internal; reached only through Services |

### k3s node

Installed with the default script. What we get out of the box and use:

| k3s component | Our use |
|---|---|
| containerd | runs the pods; images imported with `k3s ctr images import` until we have a registry |
| Traefik + ServiceLB | ingress controller listening on node ports 80/443 |
| CoreDNS | `backend`, `mongo`, `frontend` Service names |
| local-path-provisioner | default StorageClass `local-path` for our PVCs |

### Ingress and TLS

- One `Ingress` ([`k8s/ingress.yaml`](../../k8s/ingress.yaml), added 12/2) with two host rules: site host to
  `frontend:3000`, API host to `backend:8000`. No `ingressClassName`, so it
  works with Traefik on k3s and nginx on minikube.
- **cert-manager** installed from its release manifest, plus a
  `ClusterIssuer` for Let's Encrypt using the HTTP-01 solver through Traefik.
  The Ingress gets `cert-manager.io/cluster-issuer: letsencrypt` and a
  `tls:` block for both hosts, stored in Secret `shopredlive-tls`.
  Start with the Let's Encrypt staging issuer to avoid rate limits, then
  switch to production.
- Traefik redirects `:80` to `:443` (entrypoint redirect in its
  `HelmChartConfig`).
- TLS terminates at Traefik; traffic inside the node to the pods stays plain
  HTTP on the cluster network.
- `NEXT_PUBLIC_BACKEND_URL` for the VM image becomes
  `https://api.shopredlive.DOMAIN`, and the Stripe webhook URL becomes
  `https://shopredlive.DOMAIN/api/stripe/webhook`.

### MongoDB

- Stays a single-replica `Deployment` with `strategy: Recreate` on the
  `mongo-data` PVC, as in `k8s/mongo.yaml` today.
- **Proposed change:** turn on auth. Root user from
  `MONGO_INITDB_ROOT_USERNAME/PASSWORD`, and `MONGODB_URI` with credentials,
  all from a Kubernetes Secret instead of the plain env values used locally.
- Only a ClusterIP Service; never a NodePort, never in the Ingress.

### PVCs and backups

| PVC | Size | Mounted by | Backed up how |
|---|---|---|---|
| `mongo-data` | 5Gi | mongo `/data/db` | nightly `mongodump --archive --gzip` by a CronJob |
| `uploads` | 2Gi | backend `/app/uploads` | nightly tar of the volume |
| `backups` (new) | 10Gi | backup CronJob | copied off the VM |

The local-path volumes are directories under
`/var/lib/rancher/k3s/storage` on the VM disk: they survive pod restarts,
reboots and redeploys, but not losing the VM. So the backup CronJob writes
dated archives to the `backups` PVC (keep 7 daily), and a host-level timer
syncs that directory off the VM (another department machine or object
storage). Restore = scale backend to 0, `mongorestore --drop` from the
archive, untar uploads, scale back up. Volume layout, backup commands and
the restore runbook are in [`storage.md`](storage.md).

Also on the VM: set the PVs' reclaim policy to `Retain` so deleting a PVC by
accident doesn't delete data, and never run `kubectl delete -k k8s/` (it
deletes the namespace and the PVCs with it).

## Traffic from the internet

```mermaid
sequenceDiagram
    autonumber
    actor U as Student
    participant D as DNS
    participant F as VM firewall
    participant T as Traefik :443
    participant I as Ingress rules
    participant FE as frontend Service :3000
    participant BE as backend Service :8000
    participant M as mongo Service :27017

    U->>D: resolve shopredlive.DOMAIN
    D-->>U: VM public IP
    U->>F: TCP 443
    F->>T: allowed (80/443 only)
    T->>T: TLS handshake (cert from cert-manager)
    T->>I: Host: shopredlive.DOMAIN
    I->>FE: GET / (plain HTTP inside the cluster)
    FE-->>U: page + JS bundle
    U->>T: GET https://api.shopredlive.DOMAIN/products
    T->>I: Host: api.shopredlive.DOMAIN
    I->>BE: GET /products
    BE->>M: query via mongodb://mongo:27017
    M-->>BE: docs
    BE-->>U: JSON
```

## Rollout order

1. VM hardening: SSH keys, `ufw`, unattended upgrades.
2. Install k3s; check `kubectl get nodes` and the `local-path` StorageClass.
3. Build images on the VM (frontend with the public API URL) and import into
   containerd.
4. Create the Secret, then `kubectl apply -k k8s/`.
5. Add the Ingress over plain HTTP and smoke test both hosts.
6. Install cert-manager, staging issuer, then production issuer; add `tls:`.
7. Backup CronJob + off-VM sync; do one restore drill before inviting users.

## Open questions

- Will the department give us public DNS names, or only a campus-internal
  hostname? (Let's Encrypt HTTP-01 needs the site reachable from the
  internet; a campus-only name would need the department's CA or DNS-01.)
- Where do off-VM backups go?
- Registry: GHCR vs keep building on the VM.
