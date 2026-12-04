# Build tools for the Master System, Game Gear and SG-1000 stress tests: the WLA-DX Z80 assembler and linker, built
# from one release
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends build-essential ca-certificates cmake curl python3 \
  && rm -rf /var/lib/apt/lists/*
ARG WLA_DX=v10.7
RUN mkdir /wla && cd /wla && curl -fsSL https://github.com/vhelin/wla-dx/archive/refs/tags/${WLA_DX}.tar.gz | tar xz --strip-components=1 \
  && cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DGDB_DEBUGGING=OFF -DWLA_BUILD_DOCS=OFF 2>/dev/null >/dev/null || cmake -S . -B build -DCMAKE_BUILD_TYPE=Release \
  && cmake --build build -j"$(nproc)" --target wla-z80 wlalink \
  && cp build/binaries/wla-z80 build/binaries/wlalink /usr/local/bin/ && cd / && rm -rf /wla
WORKDIR /src
