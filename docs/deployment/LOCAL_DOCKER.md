# Running the stack locally with Docker Compose

```bash
cp .env.example .env      # optional: put real test keys here (gitignored)
docker compose up --build
```

| Service | URL from your machine | Image |
|---|---|---|
| frontend | http://localhost:3000 | built from `Dockerfile.frontend` |
| backend | http://localhost:8000 | built from `server/Dockerfile` |
| mongo | mongodb://localhost:27017/shopredlive | `mongo:7` |

Seed data (from the host, against the containerized Mongo):

```bash
node server/seed_categories.js
```

Notes:

- Mongo data and uploaded images live in the named volumes `mongo-data` and
  `uploads`, so they survive `docker compose down` / `up`. Use
  `docker compose down -v` to wipe them.
- `NEXT_PUBLIC_BACKEND_URL` is a **build arg** because Next.js inlines it into
  the browser bundle. If you change it, rebuild the frontend image
  (`docker compose build frontend`).
- Compose reads `.env` in the repo root for `${VAR}` substitution. Without it
  the Stripe/SignalHouse values fall back to placeholders, so payments and SMS
  won't work but everything else will.
