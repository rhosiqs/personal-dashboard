# syntax=docker/dockerfile:1

# ---- build: web (Vite) and server (esbuild bundle) ----
FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
RUN npm run build

# ---- production dependencies of the server only ----
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --no-audit --no-fund --workspace apps/server --include-workspace-root=false \
  && rm -rf node_modules/@pd

# ---- runtime ----
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    BIND=0.0.0.0 \
    PORT=8787 \
    DATA_DIR=/data \
    WEB_DIR=/app/web
WORKDIR /app
# Workspace layout kept, so packages npm nested under apps/server (version clashes) still resolve.
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=build /src/apps/server/package.json ./apps/server/package.json
COPY --from=build /src/apps/server/dist/index.js ./apps/server/dist/index.js
COPY --from=build /src/apps/web/dist ./web
RUN mkdir -p /data && chown 1000:1000 /data
USER 1000:1000
EXPOSE 8787
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# A small young generation: short-lived objects are collected often instead of piling up (lower memory use).
CMD ["node", "--max-semi-space-size=1", "apps/server/dist/index.js"]
