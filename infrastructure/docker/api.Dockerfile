# Build from the repo root:  docker build -f infrastructure/docker/api.Dockerfile .

FROM node:22-bookworm-slim AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
# Prisma's schema engine (used by the migrate stage) needs OpenSSL, which the slim image lacks.
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@degenguard/api...
RUN pnpm --filter=@degenguard/api deploy --legacy --prod /out

# One-shot migration image: compose runs it before the API starts (`target: migrate`).
# Prisma's CLI is a dev dependency, so it is not in the runtime image below. The binaries are
# called directly because `pnpm run` would first re-check dependencies and try to reinstall.
FROM build AS migrate
WORKDIR /repo/packages/database
# The seed only inserts missing system_settings rows, so running it every deploy is safe.
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && ./node_modules/.bin/tsx src/seed.ts"]

FROM node:22-bookworm-slim
ENV NODE_ENV=production TZ=UTC
WORKDIR /app
COPY --from=build /out .
# Replay scenarios and the recording they build on; the code reads them from /fixtures.
COPY --from=build /repo/fixtures/scenarios /fixtures/scenarios
COPY --from=build /repo/fixtures/recordings /fixtures/recordings
USER node
EXPOSE 4000
CMD ["node", "dist/index.js"]
