FROM node:22-alpine3.24 AS base
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack install
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter "@gym/api..."
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN pnpm --filter @gym/shared build && pnpm --filter @gym/api build

FROM base AS deps
RUN pnpm install --frozen-lockfile --prod --filter "@gym/api..."

FROM node:22-alpine3.24
RUN apk add --no-cache postgresql16-client openssl tzdata
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app ./
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/src apps/api/src
COPY apps/api/prisma apps/api/prisma
COPY apps/api/prisma.config.ts apps/api/tsconfig.json apps/api/
COPY tsconfig.base.json ./
COPY scripts scripts
COPY deploy/docker/setup.sh /usr/local/bin/elevate-setup
# install.ps1 and update.ps1 copy these to the server, so they always match the version.
COPY deploy/docker/compose.yml deploy/docker/Caddyfile /deploy/
COPY deploy/docker/scripts /deploy/scripts
COPY deploy/windows/trust-ca.ps1 /deploy/scripts/trust-ca.ps1
RUN chmod +x /usr/local/bin/elevate-setup
WORKDIR /app/apps/api
USER node
CMD ["node", "dist/main.js"]
