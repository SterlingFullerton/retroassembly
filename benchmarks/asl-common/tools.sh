# Sourced by the build.sh scripts that use asl-common: defines `run`, which runs a shell command in the console's
# folder inside the image asl-common/Dockerfile makes (RGBDS, asl and Python)
here=$(pwd)
benchmarks=$(cd "$here/.." && pwd)
docker build -q -t retroassembly-stress-asl "$benchmarks/asl-common" >/dev/null
run() { docker run --rm -v "$benchmarks:/b" -w "/b/${here#"$benchmarks"/}" retroassembly-stress-asl sh -c "set -e; $1"; }
