# Multi-Stage Single-Container Build für hAI.LANPortal (Node 22 + Express + SQLite + React)
FROM node:22-slim AS builder

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY index.html tsconfig.json vite.config.ts server.ts integrations.ts extras.ts guards.ts webportal.ts start.ts ./
COPY src ./src
COPY docker-integration ./docker-integration

RUN npm run build \
    && npx esbuild start.ts --bundle --platform=node --format=esm --packages=external --outfile=server.mjs \
    && npm prune --omit=dev

FROM node:22-slim AS runtime

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends iputils-ping traceroute \
    && rm -rf /var/lib/apt/lists/* \
    && useradd -u 10001 -m lanportal \
    && mkdir -p /data \
    && chown lanportal:lanportal /data

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.mjs ./server.mjs
COPY --from=builder /app/docker-integration ./docker-integration

ENV NODE_ENV=production
ENV PORT=3000
ENV WEBPORTAL_PORT=3089
ENV LANPORTAL_DB=/data/lanportal.db

USER lanportal
EXPOSE 3000 3089

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.mjs"]
