# minikube vs k3s

Which Kubernetes distribution should run on the (single) VM we're getting?

## minikube

- Built for **local development** on a laptop (macOS / Linux / Windows).
- Runs the cluster inside a VM or a Docker container (`--driver=docker`), so on
  a server you end up with a container-in-a-VM layer.
- Add-ons are toggled with `minikube addons enable ...` (e.g. `ingress` for
  ingress-nginx, `metrics-server`).
- Easy to load locally built images: `minikube image build` / `minikube image load`.
- Comes with a hostPath-based default StorageClass, which is fine for testing.
- Not intended for long-running or production workloads; restarting the host
  usually means `minikube start` again.

## k3s

- A **lightweight, certified Kubernetes distribution** packaged as a single
  binary. Installs as a systemd service (`curl -sfL https://get.k3s.io | sh -`).
- Designed to run on servers / edge devices with modest resources, so it fits a
  small department VM.
- Ships with the pieces we need out of the box:
  - **Traefik** as the ingress controller (LoadBalancer on ports 80/443 via the
    built-in ServiceLB).
  - **local-path-provisioner** as the default StorageClass, so PVCs just work
    on a single node.
  - CoreDNS and metrics-server.
- Starts automatically on reboot.
- Uses containerd directly; images built with Docker need to be imported
  (`k3s ctr images import`) or pushed to a registry.

## Side by side

| | minikube | k3s |
|---|---|---|
| Intended use | Local dev / learning | Servers, edge, small prod |
| Install | Binary + driver (Docker/VM) | Single binary, systemd service |
| Overhead on a VM | Extra container/VM layer | Runs natively on the host |
| Ingress | `minikube addons enable ingress` (nginx) | Traefik included |
| Storage | hostPath default class | local-path-provisioner default class |
| Survives reboot | Needs `minikube start` | Yes (systemd) |
| Getting local images in | `minikube image build/load` | `k3s ctr images import` or registry |

## Recommendation

- **On the VM: k3s.** It is a real, conformant cluster with ingress and storage
  already wired up, low overhead, and it comes back after a reboot.
- **On laptops: minikube** (or k3s via k3d if someone prefers). Our manifests
  only use standard objects (Deployment, Service, PVC, Ingress, Secret), so
  they should apply unchanged to both. The two things that differ are the
  ingress controller (nginx vs Traefik) and how images get into the cluster;
  we'll avoid hardcoding an `ingressClassName` and document both image paths.
