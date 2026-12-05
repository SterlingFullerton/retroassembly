"""After linking PPSSPP, two changes to its JavaScript:

- Each pthread worker is started from the emulator's own file. Built as an ES module, it finds that file next to itself
  (import.meta.url), but Nostalgist runs it from a blob, where a relative address can't be resolved. Nostalgist's
  locateFile maps the file's name to that blob, so the workers ask it first.
- Sound: when the queued sound runs out, RetroArch starts the next chunk 10 ms ahead, so only about that much is ever
  queued, and every short stall of the emulator thread is heard as a click. It starts 80 ms ahead instead, a reserve
  that covers those stalls, at the cost of sound lagging the picture by that much. The app sets the PSP's audio latency
  to twice that, so RetroArch's rate control keeps the reserve there.

Each change is made once, so running this again on a finished file changes nothing."""
import sys

path = sys.argv[1]
source = open(path).read()


def replace_once(old, new):
    global source
    if new in source:
        return
    if source.count(old) != 1:
        sys.exit(f'expected one {old!r} in {path}, found {source.count(old)}')
    source = source.replace(old, new)


worker = 'new URL("ppsspp_libretro.js",import.meta.url)'
replace_once(worker, '(Module["locateFile"]?Module["locateFile"]("ppsspp_libretro.js",""):' + worker + ')')
replace_once('MIN_START_OFFSET_SEC:.01', 'MIN_START_OFFSET_SEC:.08')
open(path, 'w').write(source)
