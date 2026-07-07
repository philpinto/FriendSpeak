FROM node:22-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --filter @garagenet/server... --frozen-lockfile=false

FROM deps AS build
COPY packages/shared packages/shared
COPY apps/server apps/server
COPY prisma prisma
RUN pnpm --filter @garagenet/server build

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/packages/shared /app/packages/shared
COPY --from=build /app/apps/server /app/apps/server
COPY --from=build /app/prisma /app/prisma
WORKDIR /app/apps/server
EXPOSE 4000
CMD ["node", "dist/index.js"]
