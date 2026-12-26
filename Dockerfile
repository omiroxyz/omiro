# Production image for self-hosting (Coolify or any Docker host). Vercel ignores this file.
FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-fund

FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# NEXT_PUBLIC_* values are inlined at build time; pass them as build args when they are set.
ARG NEXT_PUBLIC_ROBINHOOD_RPC_URL
ARG SOURCE_COMMIT
ENV NEXT_PUBLIC_ROBINHOOD_RPC_URL=$NEXT_PUBLIC_ROBINHOOD_RPC_URL \
    NEXT_PUBLIC_COMMIT=$SOURCE_COMMIT
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=7680 HOSTNAME=0.0.0.0 \
    NODE_OPTIONS=--max-old-space-size=384
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 7680
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:7680/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Stopping: SIGTERM lets running messages finish, up to 320 s. Set the stop grace period of the host to that (docker stop -t 320).
STOPSIGNAL SIGTERM
CMD ["node", "server.js"]
