# Express API image for ShopRedLive.
#
# Build from the REPO ROOT (the server relies on root package.json deps such as
# multer and stripe that are not listed in server/package.json):
#   docker build -f server/Dockerfile -t shopredlive-backend:dev .
#
# Runtime config comes from env vars: MONGODB_URI, PORT, STRIPE_SECRET_KEY,
# SIGNALHOUSE_API_KEY, ... (see .env.example).

FROM node:22-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production

# Install production deps from the root package.json.
# - npm install instead of npm ci: package-lock.json is currently out of sync
#   with package.json (dev deps missing), so `npm ci` refuses to run.
# - --legacy-peer-deps: @stripe/react-stripe-js@2 has a React <=18 peer range.
# TODO: regenerate the lockfile and switch to npm ci; give the server its own
# complete package.json so this image doesn't pull in Next.js/MUI.
COPY package.json package-lock.json ./
RUN npm install --omit=dev --legacy-peer-deps --no-audit --no-fund \
    && npm cache clean --force

COPY server ./server

# Uploaded product images are written to /app/uploads (server.js resolves
# ../uploads relative to server/). Mount a volume here so they persist.
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads
VOLUME ["/app/uploads"]

USER node
ENV PORT=8000
EXPOSE 8000

CMD ["node", "server/server.js"]
