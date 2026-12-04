#!/usr/bin/env python3
"""Pads a ROM image with FFh to a size: pad.py IN OUT SIZE"""
import sys

data = open(sys.argv[1], 'rb').read()
size = int(sys.argv[3], 0)
if len(data) > size:
    sys.exit('%s is %d bytes, more than %d' % (sys.argv[1], len(data), size))
open(sys.argv[2], 'wb').write(data + b'\xff' * (size - len(data)))
