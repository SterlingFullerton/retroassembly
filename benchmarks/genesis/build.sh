#!/bin/sh
# Builds the Genesis / Mega Drive stress test into out/genesis.md (see ../README.md)
set -e
cd "$(dirname "$0")"
# SGDK's own image, pinned to the build we tested (SGDK 2.09; it is made for amd64 and runs emulated on Apple silicon).
# It builds in a copy of the sources, as SGDK's makefile puts its own boot code and objects beside them
SGDK=ghcr.io/stephane-d/sgdk@sha256:b0bb8a7171f8dcbf1625685b3a839d23c5c32000019a2023d0e039dd6eadcf31
mkdir -p out
docker run --rm --platform linux/amd64 -v "$PWD:/project" --entrypoint sh "$SGDK" -c \
  'mkdir /tmp/build && cp -r /project/src /tmp/build/ && cd /tmp/build && make -s -f "$SGDK_PATH/makefile.gen" release >/dev/null && cp out/rom.bin /project/out/genesis.md'
echo "out/genesis.md"
