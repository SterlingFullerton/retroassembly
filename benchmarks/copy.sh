#!/bin/sh
# Puts the built stress tests where the app serves them from (public/stress-tests): each console's out/<console>.<ext>
set -e
cd "$(dirname "$0")"
mkdir -p ../public/stress-tests
for folder in */; do
  console=${folder%/}
  for file in "$console/out/$console".*; do
    [ -f "$file" ] || continue
    cp "$file" ../public/stress-tests/ && echo "public/stress-tests/$(basename "$file")"
  done
done
