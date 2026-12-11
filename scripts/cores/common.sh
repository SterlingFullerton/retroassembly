# Shared by the scripts that build this fork's own emulators (src/assets/cores): sourced, not run.
# Everything is fetched and built in a work folder (.cores-build, or $CORES_WORK_DIR), reused between builds; the
# patches are the ones kept beside the emulators' zips.
# shellcheck shell=bash

repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
patches=$repo/src/assets/cores
work=${CORES_WORK_DIR:-$repo/.cores-build}
out=$work/out
jobs=$(sysctl -n hw.ncpu 2> /dev/null || nproc)

emscripten_version=3.1.74
emsdk_commit=e5bd3d0874e302a18f13c5b41f5bacf9a40c8e59
retroarch_commit=9b56a92aa97cfb7da38294e424bb2496727af36a

mkdir -p "$work" "$out"

need() {
  local tool
  for tool in "$@"; do
    command -v "$tool" > /dev/null || { echo "$tool is needed on PATH"; exit 1; }
  done
}

# Emscripten, from the emsdk in the work folder, installed there the first time, or from the one $CORES_EMSDK_DIR
# names, which must have this version activated
use_emscripten() {
  local emsdk=${CORES_EMSDK_DIR:-$work/emsdk}
  if [ ! -d "$emsdk" ]; then
    git init -q "$emsdk"
    git -C "$emsdk" fetch -q --depth 1 https://github.com/emscripten-core/emsdk "$emsdk_commit"
    git -C "$emsdk" checkout -q FETCH_HEAD
    "$emsdk/emsdk" install "$emscripten_version"
    "$emsdk/emsdk" activate "$emscripten_version"
  fi
  # shellcheck source=/dev/null
  . "$emsdk/emsdk_env.sh" > /dev/null 2>&1
  local python_bin=${EMSDK_PYTHON%/*}
  export PATH="$python_bin:${EMSDK_NODE%/*}:$PATH"
  # emmake and its like ask for "python", which a newer Python doesn't provide
  command -v python > /dev/null || ln -s "$EMSDK_PYTHON" "$python_bin/python"
  emcc --version | grep -q " ${emscripten_version//./\\.} " \
    || { echo "Emscripten $emscripten_version is needed: $emsdk/emsdk install $emscripten_version, then activate it"; exit 1; }
}

# `sources <folder> <repository> <commit> [patch...]`: the repository at that commit in the folder, with the patches
# (file names in src/assets/cores) applied in order. A folder made from the same commit and patches is kept as it is,
# with what's built in it; from any other, it's made again, so nothing is ever built from a patch as it used to be.
# Each commit is fetched once, into the work folder's cache
sources() {
  local dir=$1 url=$2 commit=$3
  shift 3
  local stamp patch cache=$work/cache/$commit
  stamp=$commit$(for patch in "$@"; do shasum -a 256 < "$patches/$patch"; done)
  if [ -d "$dir" ] && [ "$(cat "$dir/.cores-build-stamp" 2> /dev/null)" = "$stamp" ]; then
    return
  fi
  if [ ! -d "$cache" ]; then
    rm -rf "${cache:?}.part"
    git init -q "$cache.part"
    git -C "$cache.part" fetch -q --depth 1 "$url" "$commit"
    git -C "$cache.part" checkout -q -B pinned FETCH_HEAD
    mv "$cache.part" "$cache"
  fi
  rm -rf "${dir:?}"
  git clone -q --branch pinned "$cache" "$dir"
  for patch in "$@"; do
    git -C "$dir" apply "$patches/$patch"
  done
  echo "$stamp" > "$dir/.cores-build-stamp"
}

# `retroarch <folder> [patch...]`: RetroArch at this fork's commit, as `sources` has it
retroarch() {
  local dir=$1
  shift
  sources "$dir" https://github.com/libretro/RetroArch "$retroarch_commit" "$@"
}

# `pack <name> <folder> <file>...`: the files of the folder (as cores/<file>) into the work folder's out/<name>_libretro.zip
pack() {
  local name=$1 stage=$2
  shift 2
  rm -f "${out:?}/${name:?}_libretro.zip"
  (cd "$stage" && zip -q -r9 "$out/${name}_libretro.zip" "$@")
  echo "built $out/${name}_libretro.zip"
}
