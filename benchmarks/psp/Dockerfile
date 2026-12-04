# The PSP stress test's build tools: the open-source pspdev toolchain and PSPSDK, pinned to one release, and xorriso
# to make the disc image
FROM --platform=linux/amd64 pspdev/pspdev:v20261101@sha256:ee385df3aa783189d5a033af5eb1d4a9cdd93718fb8bf652ec7bb48e54038a8b
RUN apk add --no-cache xorriso
WORKDIR /src
