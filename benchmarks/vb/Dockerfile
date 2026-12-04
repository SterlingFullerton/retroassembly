# The Virtual Boy stress test's build tools: GNU binutils 2.27 with John Brandwood's V810 patches (from v810-gcc,
# pinned to one commit), for the V810 assembler and linker. Only binutils is built; the test is written in assembly
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends build-essential bison ca-certificates curl flex git patch python3 texinfo zlib1g-dev \
  && rm -rf /var/lib/apt/lists/*
ARG V810_GCC_COMMIT=7d37f0e
RUN git clone https://github.com/jbrandwood/v810-gcc.git /v810-gcc && cd /v810-gcc && git checkout ${V810_GCC_COMMIT}
RUN curl -fsSL https://ftp.gnu.org/gnu/binutils/binutils-2.27.tar.bz2 | tar xj -C /tmp && cd /tmp/binutils-2.27 \
  && for p in gcc-8.0 gcc-10.0 rmv-warnings v810; do patch -p1 -i /v810-gcc/patch/binutils-2.27-$p.patch; done \
  && mkdir build && cd build \
  && CFLAGS="-O2 -w -fcommon" ../configure --build=aarch64-unknown-linux-gnu --target=v810 --prefix=/opt/v810 --disable-nls --disable-shared --disable-multilib --disable-lto --disable-werror --without-isl \
  && make -j"$(nproc)" all && make install-strip && rm -rf /tmp/binutils-2.27 /v810-gcc
ENV PATH="/opt/v810/bin:${PATH}"
WORKDIR /src
