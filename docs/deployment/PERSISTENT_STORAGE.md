# Research: persistent volumes for MongoDB and uploaded images

Author: Josh.

## Problem

A container's filesystem is thrown away when the pod is deleted, rescheduled,
or the image is updated. Two things in ShopRedLive write to disk:

- **MongoDB** writes to `/data/db`.
- **Express** saves product images with `multer.diskStorage` into `../uploads`
  relative to `server/` (`server/server.js` lines 38-49), which is
  `/app/uploads` in our backend image.

Without persistent storage, a pod restart wipes every listing (DB) and every
product photo (uploads).

## How Kubernetes handles it

- **PersistentVolume (PV)**: a piece of actual storage (a disk, a directory on
  the node, a cloud volume).
- **PersistentVolumeClaim (PVC)**: a pod's request for storage ("5Gi,
  ReadWriteOnce"). The pod mounts the claim, not the PV directly.
- **StorageClass**: tells the cluster how to create a PV automatically when a
  PVC shows up (dynamic provisioning). If a PVC doesn't name a class, the
  cluster's default class is used.
  - minikube: default class `standard` (hostPath under the minikube node).
  - k3s: default class `local-path` (directory on the VM's disk via
    local-path-provisioner).

So our manifests only need PVCs; no hand-written PVs.

## What we set up (`k8s/`)

| PVC | Size | Mounted at | Pod |
|---|---|---|---|
| `mongo-data` | 5Gi | `/data/db` | mongo |
| `uploads` | 2Gi | `/app/uploads` | backend |

- Access mode `ReadWriteOnce`: one node can mount it read/write. Fine on a
  single node.
- Both Deployments use `strategy: Recreate` so the old pod lets go of the
  volume before the new one starts (avoids two Mongo processes on the same
  data dir).
- Backend pod sets `fsGroup: 1000` so the non-root `node` user can write to
  the mounted directory.

## Things to know

- `kubectl delete -k k8s/` deletes the namespace and therefore the PVCs, and
  with the default `Delete` reclaim policy the data goes too. Fine for local
  testing; on the VM, delete individual Deployments instead, or switch the PVs
  to `Retain`.
- local-path / hostPath volumes are tied to the node's disk. They survive pod
  restarts and reboots, but not losing the VM. Backups still needed
  (`mongodump` on a CronJob, copy `uploads/`).
- Scaling the backend past 1 replica needs `ReadWriteMany` storage or (better)
  moving images to object storage like S3/MinIO.
- A StatefulSet is the usual object for databases (stable identity, per-pod
  volumes). With one Mongo replica a Deployment + PVC works the same; switch if
  we ever run a replica set.

## How to check it (minikube)

1. Create a listing with a photo.
2. `kubectl -n shopredlive delete pod -l app=mongo` and
   `kubectl -n shopredlive delete pod -l app=backend`.
3. Once the pods are Ready again, the listing and image should still be there.
