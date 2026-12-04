# The N64 stress test's build tools: libdragon's own MIPS toolchain and libdragon, pinned to one commit
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends build-essential ca-certificates curl git libpng-dev python3 && rm -rf /var/lib/apt/lists/*
ARG TOOLCHAIN_ARCH=arm64
RUN curl -fsSL -o /tmp/toolchain.deb "https://github.com/DragonMinded/libdragon/releases/download/toolchain-continuous-prerelease/gcc-toolchain-mips64-${TOOLCHAIN_ARCH}.deb" \
  && dpkg -i /tmp/toolchain.deb && rm /tmp/toolchain.deb
ENV N64_INST=/opt/libdragon
ENV PATH="${N64_INST}/bin:${PATH}"
ARG LIBDRAGON_COMMIT=e356bf3
RUN git clone https://github.com/DragonMinded/libdragon.git /libdragon && cd /libdragon && git checkout ${LIBDRAGON_COMMIT} \
  && make -j"$(nproc)" install tools-install && rm -rf /libdragon/build
WORKDIR /src
