# ShopRedLive Architecture Docs

Architecture and system-design docs for ShopRedLive (Next.js 16 frontend,
Express 5 API, MongoDB). Each doc has Mermaid diagrams that render inline on
GitHub; most also have a logo diagram (PNG) generated from Python in
[`diagrams/`](diagrams/) (see its [README](diagrams/README.md) to regenerate).

Docs marked **Proposed** describe designs that aren't built yet.

## Index

| | Doc | What it covers |
|---|---|---|
| <a href="current-system.md"><img src="img/current-system.png" width="220" alt="current system"></a> | [**Current system**](current-system.md) | Baseline at the end of Spring 2026: browser, Next.js :3000, Express :8000, MongoDB, uploads disk, Stripe, SignalHouse; the three request paths |
| *(Mermaid only)* | [**Web platform**](web-platform.md) | App Router page map, Next.js API routes vs Express routes, `AuthContext` and the `api.js` cache, listing page load sequence |
| <a href="security-architecture.md"><img src="img/security-architecture.png" width="220" alt="security architecture"></a> | [**Security architecture**](security-architecture.md) | Trust boundaries and where each check runs: rate limiting, PoW CAPTCHA, lockout, device fingerprint + MFA, velocity, triangulation, payout holds, webhook signatures |
| *(Mermaid only)* | [**Data model**](data-model.md) | ER diagram of all 10 Mongoose models, index notes, and a **Proposed** SQL mapping |
| <a href="networking.md"><img src="img/networking.png" width="220" alt="networking"></a> | [**Networking**](networking.md) | Docker Compose network vs the in-cluster setup: service DNS, ports, `BACKEND_URL` vs `NEXT_PUBLIC_BACKEND_URL` |
| <a href="proposed-vm-k8s.md"><img src="img/proposed-vm-k8s.png" width="220" alt="proposed VM + k3s"></a> | [**Proposed: VM + k3s**](proposed-vm-k8s.md) | Production target: VM, firewall, k3s, Traefik Ingress, cert-manager TLS, PVCs, backups, traffic from the internet. PlantUML: [`shopredlive-vm-k3s.puml`](../UML/deployment/src/shopredlive-vm-k3s.puml) |
| <a href="storage.md"><img src="img/storage.png" width="220" alt="storage"></a> | [**Storage**](storage.md) | PVC and volume layout for MongoDB data and uploads, backup and restore flows |
| <a href="security-platform.md"><img src="img/security-platform.png" width="220" alt="platform security"></a> | [**Proposed: platform security**](security-platform.md) | Secrets into pods, NetworkPolicies, TLS termination, shared Redis for rate-limit/CAPTCHA/MFA state |
| <a href="caching.md"><img src="img/caching.png" width="220" alt="caching"></a> | [**Caching**](caching.md) | Current caching layers (`api.js`, browser, Next.js) and a **Proposed** Redis cache for sessions, rate limits and hot listing queries |

## Suggested reading order

```mermaid
flowchart LR
    cs["Current system"] --> wp["Web platform"]
    cs --> sa["Security architecture"]
    cs --> dm["Data model"]
    wp --> net["Networking"]
    net --> vm["Proposed: VM + k3s"]
    vm --> st["Storage"]
    vm --> sp["Proposed: platform security"]
    sa --> sp
    wp --> ca["Caching"]
    sp --> ca

    click cs "current-system.md"
    click wp "web-platform.md"
    click sa "security-architecture.md"
    click dm "data-model.md"
    click net "networking.md"
    click vm "proposed-vm-k8s.md"
    click st "storage.md"
    click sp "security-platform.md"
    click ca "caching.md"

    classDef now fill:#FDECEC,stroke:#B71C1C,color:#7F0000,stroke-width:2px
    classDef infra fill:#E0F2F1,stroke:#00695C,color:#004D40,stroke-width:2px
    classDef proposed fill:#FFF3E0,stroke:#E65100,color:#BF360C,stroke-width:2px,stroke-dasharray:5 3
    class cs,wp,sa,dm now
    class net,st,ca infra
    class vm,sp proposed
```

Red: how the app works today. Teal: running it in containers. Amber dashed:
proposed.

## Related

- [`docs/deployment/`](../deployment/): deployment plan, Docker/Kubernetes
  setup, research notes; [`SYSTEM_DESIGN.md`](../deployment/SYSTEM_DESIGN.md)
  is the Kubernetes objects overview.
- [`docs/infra/ARCHITECTURE.md`](../infra/ARCHITECTURE.md): original layer
  responsibilities and flows.
- [`docs/UML/`](../UML/): PlantUML sequence, class and deployment diagrams.
