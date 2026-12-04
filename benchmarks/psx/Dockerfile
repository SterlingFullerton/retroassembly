# The PS1 stress test's build tools: PSn00bSDK 0.24's own release build, which bundles its GCC 12.3 MIPS toolchain,
# mkpsxiso and elf2x, plus chdman to pack the disc. The release is built for x86-64 Linux only, so build.sh makes this image for amd64
# (run under emulation on Apple Silicon); the stress test is small enough that this costs a few seconds
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates cmake curl mame-tools ninja-build unzip \
  && rm -rf /var/lib/apt/lists/*
ARG PSN00BSDK_VERSION=0.24
ARG PSN00BSDK_SHA256=5ada7c9478d795b22bde96ee23d6869290c14a740bcde3d57c01c342a26ded35
RUN curl -fsSL -o /tmp/sdk.zip "https://github.com/Lameguy64/PSn00bSDK/releases/download/v${PSN00BSDK_VERSION}/PSn00bSDK-${PSN00BSDK_VERSION}-Linux.zip" \
  && echo "${PSN00BSDK_SHA256}  /tmp/sdk.zip" | sha256sum -c - \
  && unzip -q /tmp/sdk.zip -d /opt && mv "/opt/PSn00bSDK-${PSN00BSDK_VERSION}-Linux" /opt/psn00bsdk && rm /tmp/sdk.zip \
  && rm -rf /opt/psn00bsdk/share/psn00bsdk/examples
ENV PSN00BSDK_LIBS=/opt/psn00bsdk/lib/libpsn00b
ENV PATH="/opt/psn00bsdk/bin:${PATH}"
WORKDIR /src
