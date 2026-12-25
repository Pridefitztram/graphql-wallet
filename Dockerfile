FROM node:24-alpine AS base
WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS dependencies
RUN --mount=type=cache,target=/root/.npm --mount=type=cache,target=/root/.cache/prisma npm ci --prefer-offline --no-fund --no-audit
COPY prisma.config.ts ./
COPY prisma ./prisma
RUN --mount=type=cache,target=/root/.cache/prisma ./node_modules/.bin/prisma generate

FROM dependencies AS migrate
USER node
CMD ["sh", "-ec", "./node_modules/.bin/prisma migrate deploy && node prisma/roles.mjs"]

FROM dependencies AS build
COPY tsconfig*.json nest-cli.json ./
COPY src ./src
RUN ./node_modules/.bin/nest build

FROM base AS runtime
ENV NODE_ENV=production
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --omit=optional --ignore-scripts --prefer-offline --no-fund --no-audit
COPY --from=build /app/dist ./dist
USER node
CMD ["node", "dist/main.js"]
