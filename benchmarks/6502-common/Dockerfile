# Toolchain for the 6502-family stress tests, used when ca65/ld65 or python3 aren't installed.
FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends cc65=2.19-1 python3 \
 && rm -rf /var/lib/apt/lists/*
