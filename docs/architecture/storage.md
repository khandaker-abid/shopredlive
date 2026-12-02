# Storage

Author: Josh. Where ShopRedLive keeps state on disk in each environment, how
the Kubernetes volumes are laid out, and how we back up and restore MongoDB
data and uploaded images.

![Storage: mongo and backend pods mount RWO PVCs bound to dynamically provisioned PVs on the node disk; proposed nightly CronJob writes to a backups PVC that is synced off the VM; restore via kubectl exec](img/storage.png)

Source: [`diagrams/storage.py`](diagrams/storage.py). Research notes on PVs,
PVCs and StorageClasses:
[`docs/deployment/PERSISTENT_STORAGE.md`](../deployment/PERSISTENT_STORAGE.md).

Manifests: [`k8s/mongo.yaml`](../../k8s/mongo.yaml),
[`k8s/backend.yaml`](../../k8s/backend.yaml). Compose:
[`docker-compose.yml`](../../docker-compose.yml). Target VM layout:
[`proposed-vm-k8s.md`](proposed-vm-k8s.md).

## What needs to persist

| Data | Written by | Path in container | Size today | Lose it and... |
|---|---|---|---|---|
| MongoDB data files | `mongod` | `/data/db` | small (seed data) | every user, listing, order, message is gone |
| Product images | Express `multer.diskStorage` (`POST /upload`) | `/app/uploads` | grows with listings, max 10 x 5 MB per upload | listings show broken images |

Everything else (Next.js build output, `node_modules`) is baked into the
images and can be rebuilt. Message `attachments` are stored inside MongoDB as
`Buffer`s, so they ride along with the database backup.

## Per environment

| Environment | MongoDB data | Uploads |
|---|---|---|
| Laptop (`npm run dev:all`) | local `mongod` dbpath | repo-root `uploads/` (gitignored) |
| Docker Compose | named volume `mongo-data` -> `/data/db` | named volume `uploads` -> `/app/uploads` |
| Kubernetes (minikube now, k3s on the VM) | PVC `mongo-data` (5Gi, RWO) -> `/data/db` | PVC `uploads` (2Gi, RWO) -> `/app/uploads` |

## Kubernetes volume layout

```mermaid
flowchart LR
    subgraph ns["namespace shopredlive"]
      direction TB
      subgraph mongoDep["Deployment mongo (replicas 1, Recreate)"]
        mpod["mongo:7<br/>/data/db"]
      end
      subgraph beDep["Deployment backend (replicas 1, Recreate)"]
        bpod["Express (user node, fsGroup 1000)<br/>/app/uploads"]
      end
      pvc1[("PVC mongo-data<br/>5Gi · RWO")]
      pvc2[("PVC uploads<br/>2Gi · RWO")]
    end

    sc{{"default StorageClass<br/>minikube: standard (hostPath)<br/>k3s: local-path"}}
    pv1[("PV (dynamic)")]
    pv2[("PV (dynamic)")]
    disk[("Node disk<br/>k3s: /var/lib/rancher/k3s/storage/...")]

    mpod -->|volumeMount| pvc1
    bpod -->|volumeMount| pvc2
    pvc1 -->|bound| pv1
    pvc2 -->|bound| pv2
    sc -. provisions .-> pv1
    sc -. provisions .-> pv2
    pv1 --> disk
    pv2 --> disk

    classDef ours fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    classDef claim fill:#E8F5E9,stroke:#2E7D32,color:#1B5E20,stroke-width:2px
    classDef infra fill:#E0F2F1,stroke:#00695C,color:#004D40,stroke-width:2px
    classDef disk fill:#F5F7F8,stroke:#455A64,color:#263238,stroke-width:2px
    class mpod,bpod ours
    class pvc1,pvc2 claim
    class sc,pv1,pv2 infra
    class disk disk
    style ns fill:#FFF8F8,stroke:#F07178,stroke-width:2px
    style mongoDep fill:#FFFFFF,stroke:#2E7D32
    style beDep fill:#FFFFFF,stroke:#B71C1C
```

Design choices (all in the manifests already):

- **Only PVCs, no hand-written PVs.** Both clusters have a default
  StorageClass that provisions a volume when the claim appears.
- **`ReadWriteOnce` + `strategy: Recreate`.** One node mounts each volume,
  and the old pod is stopped before the new one starts, so two `mongod`
  processes never share `/data/db`.
- **Backend stays at 1 replica** while uploads are on an RWO volume (a pod
  scheduled on another node couldn't attach it).
- **`fsGroup: 1000`** on the backend pod so the non-root `node` user can
  write into the freshly provisioned volume.

## Backup

Two things to back up, done differently: MongoDB with `mongodump` (a
consistent logical dump, safe while the server runs), uploads as a plain tar
of the directory.

### Today (manual, works on Compose and minikube)

```bash
# --- Docker Compose ---
docker compose exec -T mongo mongodump --db shopredlive --archive --gzip > backup/mongo-$(date +%F).archive.gz
docker compose exec -T backend tar czf - -C /app uploads > backup/uploads-$(date +%F).tgz

# --- Kubernetes ---
kubectl -n shopredlive exec deploy/mongo -- mongodump --db shopredlive --archive --gzip > backup/mongo-$(date +%F).archive.gz
kubectl -n shopredlive exec deploy/backend -- tar czf - -C /app uploads > backup/uploads-$(date +%F).tgz
```

### Proposed (on the VM)

A nightly `CronJob` in the cluster, plus a host timer that ships the files
off the VM, as laid out in `proposed-vm-k8s.md`.

```mermaid
sequenceDiagram
    autonumber
    participant CJ as CronJob mongo-backup (02:00)
    participant M as mongo Service :27017
    participant BK as PVC backups
    participant UP as PVC uploads (read-only mount)
    participant H as VM host timer (03:00)
    participant OFF as Off-VM storage

    CJ->>M: mongodump --uri mongodb://mongo:27017/shopredlive --archive --gzip
    M-->>CJ: archive stream
    CJ->>BK: mongo-YYYY-MM-DD.archive.gz
    CJ->>UP: tar czf uploads
    CJ->>BK: uploads-YYYY-MM-DD.tgz
    CJ->>BK: delete files older than 7 days
    H->>BK: read local-path directory
    H->>OFF: rsync / rclone copy
```

The uploads PVC is RWO, so on a single node the CronJob pod can mount it
alongside the backend (same node); on a multi-node cluster it would need to
be scheduled onto the backend's node.

## Restore

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin
    participant K as kubectl
    participant BE as Deployment backend
    participant M as mongo pod
    participant UP as uploads volume

    A->>K: scale deploy/backend --replicas=0
    Note over BE: no writes while restoring
    A->>K: exec -i deploy/mongo -- mongorestore --archive --gzip --drop < mongo-DATE.archive.gz
    K->>M: restore shopredlive db
    A->>K: scale deploy/backend --replicas=1
    A->>K: exec -i deploy/backend -- tar xzf - -C /app < uploads-DATE.tgz
    K->>UP: files restored
    A->>A: open a listing with photos to check
```

Restore drill checklist: restore into a throwaway minikube namespace first,
compare `db.products.countDocuments()` and `ls /app/uploads | wc -l` against
production, then do it for real.

## Gotchas

- `kubectl delete -k k8s/` deletes the namespace, which deletes the PVCs,
  which (with the default `Delete` reclaim policy) deletes the data. Use
  `kubectl delete deploy ...` for app-only teardown.
- `docker compose down -v` does the same to the Compose volumes.
- hostPath / local-path volumes live on one node's disk. They survive pod
  restarts and reboots, not losing the node or VM; that's what the backups
  are for.
- Moving uploads to object storage (MinIO or S3) later would remove the RWO
  limit on backend replicas and make images part of a separate backup story.
