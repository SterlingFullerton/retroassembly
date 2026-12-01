# Pinned by digest as well as tag, so a tag moved to another image can't change what's built
ARG BUILD_IMAGE=node:26.12.1-slim@sha256:94816674c62774da0d099a947bf4613b9e1972a2733abd0d0cd80e795f8411d0
ARG GO_IMAGE=golang:1.27.4-alpine@sha256:70bd7ddea8b6cbe5d6943cde279d6b67feb10cc924fb9100d1d8757c1575b280
ARG PROD_IMAGE=alpine:3.24.4@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf
ARG PNPM_VERSION=12.11.2

# Everything Node builds (the browser app, the emulators, the game info database) is the same on every platform, so it's
# built once, on the build machine
FROM --platform=$BUILDPLATFORM ${BUILD_IMAGE} AS base
WORKDIR /app
ARG PNPM_VERSION
RUN npm i -g pnpm@${PNPM_VERSION}

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches patches
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm fetch

# RetroArch's official browser emulators, downloaded once from libretro's build server and packed for the app to serve
# (scripts/retroarch-cores.ts). This layer only reruns when the script or the emulator list changes
FROM base AS retroarch-cores
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libarchive-tools \
    && rm -rf /var/lib/apt/lists/*
COPY scripts/retroarch-cores.ts scripts/
COPY src/consoles src/consoles
COPY src/input src/input
RUN node scripts/retroarch-cores.ts /cores

# The game info database the app looks games up in (scripts/game-info.ts), built from libretro's and LaunchBox's own
# databases. Each build asks both servers whether their files changed, and rebuilds it with their latest data if so
FROM deps AS game-info
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libarchive-tools \
    && rm -rf /var/lib/apt/lists/*
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm i --offline --frozen-lockfile --ignore-scripts
ADD https://buildbot.libretro.com/assets/frontend/database-rdb.zip /inputs/database-rdb.zip
ADD https://gamesdb.launchbox-app.com/Metadata.zip /inputs/Metadata.zip
COPY scripts/game-info.ts scripts/
COPY scripts/game-info scripts/game-info
RUN node scripts/game-info.ts /inputs/database-rdb.zip /inputs/Metadata.zip /game-info/game-info.sqlite

# The browser app, which the server sends as it is
FROM deps AS builder
ARG RETROASSEMBLY_BUILD_TIME_VITE_VERSION
ENV RETROASSEMBLY_BUILD_TIME_VITE_VERSION=$RETROASSEMBLY_BUILD_TIME_VITE_VERSION
ENV SKIP_INSTALL_SIMPLE_GIT_HOOKS=true
COPY . .
COPY --from=retroarch-cores /cores public/cores
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm i --frozen-lockfile
RUN node --run=build:client

# The server (server/): one static binary, built on the build machine for each platform the image is for
FROM --platform=$BUILDPLATFORM ${GO_IMAGE} AS server
ARG TARGETOS
ARG TARGETARCH
# The server, beside the API it shares with the game service (nas-games/api), which its go.mod points to as ../
WORKDIR /src/server
COPY nas-games/api /src/nas-games/api
COPY server/go.mod server/go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY server ./
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -tags nodynamic -trimpath -ldflags="-s -w" -o /retroassembly ./cmd/retroassembly

# Alpine rather than an image with nothing but the server, so a container keeps a shell, wget for health checks, and the
# system's certificate authorities and time zones
FROM ${PROD_IMAGE} AS production
RUN apk add --no-cache ca-certificates su-exec tzdata
WORKDIR /app
COPY --from=server /retroassembly ./retroassembly
COPY --from=builder /app/dist/client ./dist/client
COPY --from=builder /app/src/databases/migrations ./src/databases/migrations
COPY --from=game-info /game-info ./game-info
COPY --chmod=755 scripts/docker-entrypoint.sh ./docker-entrypoint.sh

VOLUME ["/app/data"]
EXPOSE 8000
# The server runs as PUID:PGID (1000 by default), not root: see scripts/docker-entrypoint.sh
ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["/app/retroassembly"]
