# Sourced by the 6502-family build.sh scripts. Defines `run`, which runs a command in the
# console's folder with cc65 2.19 (ca65, ld65) and python3: on this machine when both are
# installed (brew install cc65), otherwise in the Docker image 6502-common/Dockerfile makes.
here=$(pwd)
benchmarks=$(cd .. && pwd)   # build.sh has changed to its console folder
if command -v ca65 >/dev/null 2>&1 && command -v ld65 >/dev/null 2>&1 && command -v python3 >/dev/null 2>&1; then
    run() { "$@"; }
else
    docker build -q -t retroassembly-stress-6502 "$benchmarks/6502-common" >/dev/null
    run() { docker run --rm -v "$benchmarks:/b" -w "/b/${here#"$benchmarks"/}" retroassembly-stress-6502 "$@"; }
fi
