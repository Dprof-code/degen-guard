# Build from the repo root:  docker build -f infrastructure/docker/worker.Dockerfile .

FROM node:22-bookworm-slim AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@degenguard/worker...
RUN pnpm --filter=@degenguard/worker deploy --legacy --prod /out

FROM node:22-bookworm-slim
ENV NODE_ENV=production TZ=UTC
WORKDIR /app
COPY --from=build /out .
# Replay scenarios and the recording they build on; the code reads them from /fixtures.
COPY --from=build /repo/fixtures/scenarios /fixtures/scenarios
COPY --from=build /repo/fixtures/recordings /fixtures/recordings
USER node
CMD ["node", "dist/index.js"]
