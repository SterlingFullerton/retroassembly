#!/usr/bin/env bash
# Builds melonDS DS for the browser, in up to three ways:
#   plain    melondsds_libretro.zip                 for playing alone
#   linked   melondsds_linked_libretro.zip          its local wireless bridged to JavaScript, so linked consoles can
#                                                   play together
#   threads  melondsds_linked_threads_libretro.zip  linked, on a thread of its own, for the consoles a page runs
#                                                   beside its own, which would otherwise all share the page's thread
# `build-melondsds.sh [plain] [linked] [threads]`, all three without arguments. Each zip holds
# cores/melondsds_libretro.js and .wasm; the threaded one also its sound's script, cores/melondsds_libretro.aw.js.
# Needs cmake, ninja, git and zip on PATH (for example `brew install cmake ninja`). See common.sh for the rest.
set -euo pipefail
# shellcheck source=scripts/cores/common.sh
. "$(dirname "$0")/common.sh"

# melonDS DS 1.4.0 by commit, with what it fetches pinned by commit: the same as the server's build
# (nas-games/Dockerfile, stage melondsds), whose patch is a copy of melondsds_libretro.patch
melondsds_commit=f394adbacb5722ee97c1b37c8064da9a25818310
melondsds_pins=(
  -DMELONDS_REPOSITORY_TAG=16f127dbb587a73371827ce79689c5d237c4b59b
  -DLIBRETRO_COMMON_REPOSITORY_TAG=fa8a1b572a444fcb552007019f8caf68281108aa
  -DEMBED_BINARIES_REPOSITORY_TAG=078b62beba97e8192c99bfb16d5e17220cfc7598
  -DGLM_REPOSITORY_TAG=6f14f4792a0cde5d0cf2c910506724d61cb95834
  -DLIBSLIRP_REPOSITORY_TAG=e61dbd459c8c06607b3a84694489427e8ec60f17
  -DPNTR_REPOSITORY_TAG=a47fe167703b0ac3bfad00785b20b0dce6712509
  -DFMT_REPOSITORY_TAG=1be298e1bd68957e4cd352e1f676f00e07dcfb57
  -DYAMC_REPOSITORY_TAG=4e015a7e8eb0d61c34e6928676c8c78881a72d73
  -DSPAN_LITE_REPOSITORY_TAG=f63fe2974943b5f555b928b10d910e457fbb93d4
  -DDATE_REPOSITORY_TAG=179a6b921ccd6179b5b04dce812a89f71a51b4df
  -DZLIB_REPOSITORY_TAG=da607da739fa6047df13e66a2af6b8bec7c2a498
)

variants=("$@")
[ ${#variants[@]} -gt 0 ] || variants=(plain linked threads)
for variant in "${variants[@]}"; do
  case $variant in
    plain | linked | threads) ;;
    *) echo "usage: $0 [plain] [linked] [threads]"; exit 1 ;;
  esac
done

need cmake ninja git zip
use_emscripten

# RetroArch, with the patch the browser's DS emulators use and the netpacket bridge
ra=$work/melondsds/retroarch
retroarch "$ra" desmume2015_libretro.retroarch.patch netpacket.retroarch.patch

# melonDS DS, with the server's patch and the browser's
src=$work/melondsds/core
sources "$src" https://github.com/JesseTG/melonds-ds.git "$melondsds_commit" \
  melondsds_libretro.patch melondsds_libretro.web.patch

# A static library without JIT, OpenGL or threads of its own, with C++ exceptions (melonDS DS reports errors by throwing),
# built against RetroArch's own libretro-common: linked into one program, each function is there once, so the structures
# the core and RetroArch pass each other must be RetroArch's. `compile <build folder> <flags>` builds it there, and the
# core with everything it links as one archive, <build folder>.a, for RetroArch's libretro_emscripten.a
compile() {
  local build=$1 flags=$2 a o
  local b=$src/$build
  emcmake cmake -S "$src" -B "$b" -G Ninja -DCMAKE_BUILD_TYPE=Release \
    "-DCMAKE_C_FLAGS=$flags" "-DCMAKE_CXX_FLAGS=$flags" \
    "-DFETCHCONTENT_SOURCE_DIR_LIBRETRO-COMMON=$ra/libretro-common" \
    -DENABLE_JIT=OFF -DENABLE_OPENGL=OFF -DENABLE_THREADED_RENDERER=OFF -DENABLE_DYNAMIC=OFF -DHAVE_MMAP=OFF \
    "${melondsds_pins[@]}"
  cmake --build "$b" -j"$jobs"
  {
    echo "create $b.a"
    for a in src/libretro/melondsds_libretro.so libretro-common.a libslirp.a _deps/zlib-build/libz.a \
             _deps/fmt-build/libfmt.a _deps/glm-build/glm/libglm.a _deps/melonds-build/src/libcore.a \
             _deps/melonds-build/src/teakra/src/libteakra.a; do
      echo "addlib $b/$a"
    done
    for o in "$b"/src/libretro/CMakeFiles/libretro-assets.dir/embedded/*.o; do echo "addmod $o"; done
    echo save
    echo end
  } | emar -M
}

# RetroArch with the core. `link <name> <archive> <make options...>` builds it into <name>_libretro.zip
link() {
  local name=$1 archive=$2
  local stage=$work/melondsds/zip-$name
  shift 2
  cd "$ra"
  git clean -q -fdx -e .cores-build-stamp
  cp "$src/$archive.a" libretro_emscripten.bc
  emmake make -f Makefile.emscripten LIBRETRO=melondsds "$@" \
    STACK_SIZE=8388608 INITIAL_HEAP=268435456 EXTRA_LDFLAGS=-fexceptions -j"$jobs" all
  mkdir -p "$stage/cores"
  mv melondsds_libretro.js melondsds_libretro.wasm "$stage/cores/"
  local files=(cores/melondsds_libretro.js cores/melondsds_libretro.wasm)
  if [ -f melondsds_libretro.aw.js ]; then
    mv melondsds_libretro.aw.js "$stage/cores/"
    files+=(cores/melondsds_libretro.aw.js)
    # The page starts the emulator from a copy of its script, not from an address beside which the others are: where its
    # threads' script and its sound's are, the page says (Module.mainScriptUrlOrBlob, Module.audioWorkletScript)
    node "$repo/scripts/cores/threads-scripts.mjs" "$stage/cores/melondsds_libretro.js"
  fi
  pack "$name" "$stage" "${files[@]}"
}

wanted() {
  local variant
  for variant in "${variants[@]}"; do
    [ "$variant" != "$1" ] || return 0
  done
  return 1
}

if wanted plain || wanted linked; then
  compile build-em -fexceptions
fi
# Plain, for playing alone: without Asyncify every frame runs straight through, about a fifth less work each
if wanted plain; then
  link melondsds build-em ASYNC=0
fi
# Linked, with Asyncify: a console waiting for another's packet sleeps inside its frame, which lets the page deliver it
if wanted linked; then
  link melondsds_linked build-em ASYNC=1 ASYNCIFY_STACK_SIZE=131072
fi
# Linked, on a thread of its own (RetroArch's PROXY_TO_PTHREAD), drawing to a canvas handed to that thread and heard
# through an AudioWorklet: a console waiting for another's packet sleeps on its own thread, so without Asyncify. Only
# for pages sent with cross-origin isolation headers, which threads need. The core is compiled again for it: a program
# whose memory threads share is linked only from code compiled for that
if wanted threads; then
  compile build-em-threads "-fexceptions -pthread"
  link melondsds_linked_threads build-em-threads ASYNC=0 PROXY_TO_PTHREAD=1 HAVE_AUDIOWORKLET=1 HAVE_RWEBAUDIO=0
fi
