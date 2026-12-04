# The 32X stress test's build tools: GNU binutils and GCC (C only, with libgcc) for the SH-2 and for the 68000, built
# from the GNU releases
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends build-essential ca-certificates curl xz-utils \
    libgmp-dev libmpfr-dev libmpc-dev python3 && rm -rf /var/lib/apt/lists/*
ARG BINUTILS=2.43.1
ARG GCC=14.2.0
RUN mkdir /tools-src && cd /tools-src \
  && curl -fsSL https://ftp.gnu.org/gnu/binutils/binutils-${BINUTILS}.tar.xz | tar xJ \
  && curl -fsSL https://ftp.gnu.org/gnu/gcc/gcc-${GCC}/gcc-${GCC}.tar.xz | tar xJ \
  && for target in sh-elf:--with-cpu=m2:--with-endian=big:--with-multilib-list=m2 m68k-elf:--with-cpu=68000:--disable-multilib; do \
       name=${target%%:*}; options=$(echo "${target#*:}" | tr ':' ' '); \
       mkdir build-binutils-$name && cd build-binutils-$name \
       && ../binutils-${BINUTILS}/configure --target=$name --prefix=/opt/toolchain --disable-nls --disable-werror \
          --disable-gdb --disable-sim --disable-gprofng \
       && make -j"$(nproc)" MAKEINFO=true && make MAKEINFO=true install && cd .. \
       && mkdir build-gcc-$name && cd build-gcc-$name \
       && ../gcc-${GCC}/configure --target=$name --prefix=/opt/toolchain --enable-languages=c --without-headers \
          --with-newlib --disable-nls --disable-shared --disable-threads --disable-libssp --disable-libquadmath \
          --disable-libgomp --disable-libatomic $options \
       && make -j"$(nproc)" all-gcc all-target-libgcc && make install-gcc install-target-libgcc && cd .. \
       || exit 1; done \
  && cd / && rm -rf /tools-src
ENV PATH="/opt/toolchain/bin:${PATH}"
WORKDIR /src
