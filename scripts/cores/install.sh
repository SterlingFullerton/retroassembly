#!/usr/bin/env bash
# Puts emulators built here into the app: `install.sh <name>...` copies each <name>_libretro.zip from the work
# folder to src/assets/cores and writes its fingerprint in SHA256SUMS, which a unit test checks
set -euo pipefail
# shellcheck source=scripts/cores/common.sh
. "$(dirname "$0")/common.sh"

[ $# -gt 0 ] || { echo "usage: $0 <name>... (melondsds, melondsds_linked, melondsds_linked_threads, gambattelink, ...)"; exit 1; }
for name in "$@"; do
  zip=${name}_libretro.zip
  [ -f "$out/$zip" ] || { echo "$out/$zip isn't built"; exit 1; }
  cp "$out/$zip" "$patches/$zip"
  sum=$(shasum -a 256 < "$patches/$zip" | cut -d' ' -f1)
  { grep -v "  $zip\$" "$patches/SHA256SUMS" || true; echo "$sum  $zip"; } | LC_ALL=C sort -k2 > "$patches/SHA256SUMS.new"
  mv "$patches/SHA256SUMS.new" "$patches/SHA256SUMS"
  echo "$zip: $sum"
done
