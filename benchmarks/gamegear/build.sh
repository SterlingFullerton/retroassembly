#!/bin/sh
# Builds the stress test into out/gamegear.gg (see ../README.md), with the tools the Master System, Game Gear and SG-1000
# share (../sega-z80-common)
set -e
exec "$(dirname "$0")/../sega-z80-common/build.sh" gamegear gg
