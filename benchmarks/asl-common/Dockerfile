# Build tools for the Game Boy, Game Boy Color, Neo Geo Pocket, WonderSwan, ColecoVision, Odyssey² and Channel F
# stress tests, each pinned to one release:
# - RGBDS, the Game Boy assembler, linker and header fixer, from its source on GitHub
# - The Macro Assembler AS (asl), for the TLCS-900, V30, Z80, 8048 and F8, from its author's source archive
# - Python, for the font, tables, headers and checksums
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends build-essential bison ca-certificates curl libpng-dev pkg-config python3 \
  && rm -rf /var/lib/apt/lists/*
ARG RGBDS_VERSION=1.0.4
RUN curl -fsSL "https://github.com/gbdev/rgbds/archive/refs/tags/v${RGBDS_VERSION}.tar.gz" | tar xz -C /tmp \
  && make -C /tmp/rgbds-${RGBDS_VERSION} -j"$(nproc)" rgbasm rgblink rgbfix Q= \
  && cp /tmp/rgbds-${RGBDS_VERSION}/rgbasm /tmp/rgbds-${RGBDS_VERSION}/rgblink /tmp/rgbds-${RGBDS_VERSION}/rgbfix /usr/local/bin/ \
  && rm -rf /tmp/rgbds-${RGBDS_VERSION}
ARG ASL_BUILD=142-bld318
RUN curl -fsSL "http://john.ccac.rwth-aachen.de:8000/ftp/as/source/c_version/asl-current-${ASL_BUILD}.tar.gz" | tar xz -C /tmp \
  && cd /tmp/asl-current && sed 's/-march=athlon64//' Makefile.def-samples/Makefile.def-x86_64-unknown-linux > Makefile.def \
  && make -j"$(nproc)" binaries && cp asl p2bin plist /usr/local/bin/ && rm -rf /tmp/asl-current
WORKDIR /src
