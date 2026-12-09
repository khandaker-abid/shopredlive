# Architecture diagrams (Python `diagrams`)

The PNGs in `docs/architecture/img/` are generated from the Python scripts in this
folder with the [`diagrams`](https://diagrams.mingrammer.com/) library, which
draws Graphviz graphs using real product logos (MongoDB, Next.js, Node.js,
Stripe, Kubernetes objects, ...). Edit the script, re-run it, and commit the
script and the PNG together.

## Setup

1. Install Graphviz (provides `dot`):
   - macOS: `brew install graphviz`
   - Ubuntu/Debian: `sudo apt-get install graphviz`
2. Install the Python package (Python 3.9+), ideally in a virtualenv:

   ```bash
   python3 -m venv .venv && source .venv/bin/activate
   pip install diagrams
   ```

## Regenerating

Run the scripts from this folder (they import `_style.py` from here):

```bash
cd docs/architecture/diagrams
python <name>.py          # writes ../img/<name-with-dashes>.png
for f in [a-z]*.py; do [ "$f" = make_icons.py ] || python "$f"; done   # all of them
```

Each script calls `Diagram(..., show=False)`, so nothing pops open; the PNG is
written straight to `docs/architecture/img/`.

## Files

| File | What it is |
|---|---|
| `_style.py` | Shared palette and helpers (`cluster()`, `graph_attr()`, `out()`, `icon()`). Brand red `#B71C1C` / `#F07178` is used for ShopRedLive's own services, blue for users/edge, green for data, purple for third-party APIs, amber for security. |
| `make_icons.py` | Draws the badges in `icons/` for things `diagrams` has no logo for (e.g. SignalHouse). Uses only `dot`; re-run after changing a badge. |
| `icons/*.png` | Generated badges, committed so the diagram scripts work without running `make_icons.py` first. |
| `*.py` (others) | One script per diagram, listed below. |

## Diagrams

| Script | Output | Used in |
|---|---|---|
| `current_system.py` | `img/current-system.png` | [`current-system.md`](../current-system.md) |
| `security_architecture.py` | `img/security-architecture.png` | [`security-architecture.md`](../security-architecture.md) |
| `networking.py` | `img/networking.png` | [`networking.md`](../networking.md) |
| `proposed_vm_k8s.py` | `img/proposed-vm-k8s.png` | [`proposed-vm-k8s.md`](../proposed-vm-k8s.md) |
| `storage.py` | `img/storage.png` | [`storage.md`](../storage.md) |
| `security_platform.py` | `img/security-platform.png` | [`security-platform.md`](../security-platform.md) |
| `caching.py` | `img/caching.png` | [`caching.md`](../caching.md) |

Icons used: `diagrams.onprem` (MongoDB, Redis, Traefik, Docker, k3s,
cert-manager, Let's Encrypt), `diagrams.k8s` (Pod, Deployment, Service,
Ingress, PVC, PV, StorageClass, Secret, NetworkPolicy, CronJob),
`diagrams.programming` (Next.js, React, Node.js), `diagrams.saas.payment.Stripe`,
`diagrams.generic` (Ubuntu, firewall, storage) and our own badges from
`icons/` via `diagrams.custom.Custom`.

## Tips

- If a layout comes out tangled, the usual fixes are: drop an edge that only
  repeats what a label already says, flip `direction` between `LR` and `TB`,
  or use `xlabel=` instead of `label=` so Graphviz doesn't reserve space for
  the label in the middle of the edge.
- Set `PYTHONDONTWRITEBYTECODE=1` (or delete `__pycache__/`) so importing
  `_style.py` doesn't leave bytecode next to the scripts.

## Conventions

- Colored `Cluster`s via `graph_attr=cluster(COLOR, BG)` from `_style.py`.
- Label edges with the protocol/port/env var that makes the connection.
- Anything that doesn't exist in the repo yet goes in a diagram whose title
  starts with **Proposed**.
- Keep labels short (two or three lines) so the PNG stays readable on GitHub.
