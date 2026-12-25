# Emulators built for this fork

RetroArch's official browser build has no emulator for these consoles, so they're built here from libretro's source
with Emscripten 3.1.74 and RetroArch 9b56a92, and shipped with the app. Each `<core>_libretro.zip` holds the
`.js` and `.wasm` the build produces; patches, where a core needs them, sit beside it, and the scripts that build
them are in `scripts/cores`.

Each zip's fingerprint is in `SHA256SUMS`, which a unit test checks, so a rebuilt zip goes in with its new line. The
game service (`nas-games`) builds melonDS for the server from the same commit with a copy of `melonds_libretro.patch`
(`nas-games/patches/melonds.patch`); the same test checks that the two patches and commits match.

## Building them

The scripts in `scripts/cores` build these emulators from source, with the patches kept here beside the zips:

| Script                  | Builds                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `build-melondsds.sh`    | melonDS DS: `plain`, `linked` and `threads`, all three unless told which                    |
| `build-gambattelink.sh` | Gambatte with a link cable                                                                  |
| `build-core.sh <core>…` | `mupen64plus_next`, `desmume`, `desmume2015`, `melonds`                                     |
| `build-ppsspp.sh`       | PPSSPP as far as its bitcode and FFmpeg's libraries; the link with RetroArch isn't scripted |
| `install.sh <name>…`    | Copies a built `<name>_libretro.zip` here and writes its line in `SHA256SUMS`               |

They need git, make and zip, and for melonDS DS cmake and ninja. Everything else is fetched by commit into a work
folder, `.cores-build` at the repository's root (or `$CORES_WORK_DIR`): Emscripten's SDK, installed there the first
time (or the one `$CORES_EMSDK_DIR` names), RetroArch and each emulator's source. The folder is reused between builds;
sources whose commit or patches have changed since are made again, so nothing is built from a patch as it used to be.
The zips are left in its `out` folder for `install.sh`.

The Atari emulators (`a5200`, `prosystem`, `stella2014`) need no patch: they were built by
[retroassembly-custom-cores](https://github.com/arianrhodsandlot/retroassembly-custom-cores)'s `build-cores.sh`.

## melonDS DS

melonDS DS is the DS's emulator by default, and the one linked DS games run: every player's DS runs on the host's
computer, each in a frame of its own, and the page passes their wireless packets between them. It's built three ways:
`melondsds_libretro.zip` plainly, for playing alone; `melondsds_linked_libretro.zip`, with its local wireless bridged
to the page; and `melondsds_linked_threads_libretro.zip`, the linked one on a thread of its own.

- **Sources:** melonDS DS 1.4.0 by commit, and everything it fetches pinned by commit, as the server builds it.
  `melondsds_libretro.patch` is the server's patch (a copy of `nas-games/patches/melondsds.patch`, which a unit test
  checks); `melondsds_libretro.web.patch` adds the browser's part: a host waits for a reply from each client the
  command was for (up to four consoles tested), a client takes only the host's packets as host packets, and a console
  waiting for another's packet sleeps until one arrives.
- **Asyncify:** a console waits for the others' packets inside its frame. The linked build uses Asyncify (`ASYNC=1`)
  so that wait can sleep and let the page deliver packets. Asyncify makes every frame slower, so the plain build, with
  no other console to wait for, is linked without it (`ASYNC=0`).
- **A thread of its own:** the threaded build is the linked one with RetroArch's `PROXY_TO_PTHREAD`: RetroArch and the
  core run on a thread, drawing to a canvas handed to it and heard through an AudioWorklet (`HAVE_AUDIOWORKLET=1`, its
  script, `.aw.js`, in the zip), and a console waiting for a packet sleeps on that thread, so without Asyncify. The
  consoles in frames run it where their frame is cross-origin isolated. A browser may run a frame on the thread of the
  page that shows it (Firefox does, for a frame on the page's site), and every console then shared that one thread; on
  a thread of its own a console leaves the page's alone. The core is compiled a second time for it, with `-pthread`.
  What it would otherwise ask the browser's thread each frame, and wait for, it doesn't: the gamepads are asked for
  without waiting, the canvas's size on the page is remembered, and the page turns off commands by standard input
  (`stdin_cmd_enable`). `scripts/cores/threads-scripts.mjs` then makes its script startable from a copy of itself, as
  the app starts every emulator (`Module.mainScriptUrlOrBlob`, `Module.audioWorkletScript`), runs its loop's turns on
  its own thread, has the thread's branch of the script not be the one the app takes the module from, and gives the
  sound's script the clock Emscripten 3.1.74 expects there.
- **C++ exceptions:** on (`-fexceptions`), as melonDS DS reports errors by throwing; without them a game silently fails
  to load.
- **One libretro-common:** the core is built against RetroArch's own libretro-common. Linked into one program, each
  function is there once, so the structures the two sides pass each other must be RetroArch's.
- **Wireless addresses:** consoles need different ones to link. RetroArch's `netplay_nickname` is set differently for
  each (it is the username the core is given) and the core option `melonds_mac_address_mode` to `from-username`.

## Gambatte with a link cable

Gambatte with a link cable (`gambattelink`) is for linked Game Boy and Game Boy Color games: both players' Game Boys
run on the host's computer, the second in a frame of its own, and the page passes the cable's bytes between them.

- **The cable** (`libgambatte/libretro/web_serial.cpp`, in `gambattelink_libretro.patch`): Gambatte's own network link
  uses sockets, which a browser doesn't have. In its place the two consoles' bytes travel as packets through libretro's
  netpacket interface, which RetroArch's web build hands to the page (the bridge below, shared with melonDS DS). The
  page starts the link with `Module._netpacket_start(id)`, `0` for one console and `1` for the other; the core's link
  options aren't used.
- **Timing:** the two emulators each run a frame at a time, at moments of their own, while a cable's bytes come many
  to a frame and each waits on the other console. So neither waits for the other's next frame:
  - A console that clocks a transfer sends its byte as the transfer starts and carries on. Only when the transfer is
    done does it wait for the other's byte, if it isn't there yet (up to 60 ms, then `0xFF`, as with no cable).
  - The other console answers the moment the byte arrives, between its frames, with the byte its game has ready, and
    is then run on a short way to take the byte in and have its next ready. If its game wasn't ready it's run on, up
    to a frame, until it is; a game that still isn't is answered `0xFF` at once.
  - What a console is run on between frames its next frames make up for, so neither gets ahead of the clock.
- **Asyncify:** the wait at the end of a transfer sleeps inside the frame (`ASYNC=1`), which lets the page deliver the
  byte.
- **The page's part:** it sets `Module.netpacketEager = true` before the game starts, so a packet is handed to the
  core as it arrives (`Module._netpacket_poll()`) rather than at the console's next frame. Run-ahead and rewind must be
  off: a console run again from a snapshot would send its bytes again.
- **A fix along the way:** a game that reads a transfer part-way through was given the same first bits again
  (`gambatte-memory.cpp`); the bits taken are now gone from what's still to come.

## The bridge

RetroArch's web build has no netplay, so `netpacket.retroarch.patch` has it take a core's netpacket interface itself
and hand the packets to the page. melonDS DS and Gambatte are both built with it:

- `Module._netpacket_start(id)`: once the game has loaded, starts the link: `0` for the console that hosts, `1`–`15`
  for the others. Returns `1` if started.
- `Module._netpacket_connected(id)` / `Module._netpacket_disconnected(id)`: tells the host another console has joined
  or left (the host is told about `1` by `netpacket_start` itself).
- `Module._netpacket_stop()`: ends the link.
- `Module.onNetpacket(bytes, to)`: set by the page before start; called with each packet the console sends (a
  `Uint8Array` it may keep) and the console it's for, `0xFFFF` meaning every other one.
- `Module.netpacketReceive(bytes, from)`: defined by `netpacket_start`; the page calls it with each packet from
  another console and that console's id. It wakes a console waiting for a packet.
- `Module._netpacket_frame_count()`: frames run, to show speed.
- `Module.netpacketEager` / `Module._netpacket_poll()`: with the first set by the page, a packet is handed to the core
  as it arrives, between frames, by the second, rather than at the next frame. For Gambatte's link cable; melonDS DS
  doesn't use it.
- Threaded only: `Module._netpacket_inbox()`, `Module._netpacket_outbox()` and `Module._netpacket_relay(1)`. The
  emulator keeps the packets in and out in two queues in its memory (their layout is described in the patch), so a
  worker of the page's can pass them without the browser's thread (`src/emulator/linked-ds/relay.ts`): it writes each
  packet from another console into the inbox and wakes the emulator (`Atomics.notify` on the count of bytes written),
  and sends on what it finds in the outbox, where the emulator wakes it in turn. `netpacket_relay(1)`, before
  `netpacket_start`, has every packet out go to the outbox, not to `Module.onNetpacket`. Without such a worker the two
  calls above work as they do unthreaded, through the browser's thread.
- Threaded only: `Module._netpacket_tell_frames(1)` has the emulator call `Module.onFrameShown()` as each frame it drew
  reaches its canvas, which the page can't otherwise see from the browser's thread.

The patch is the bridge as the threaded melonDS DS was built with it. The zips built before it (`gambattelink`, and
melonDS DS plain and linked) were built with earlier versions, whose unthreaded code is the same but for the plain and
linked melonDS DS's lacking Gambatte's `netpacketEager`, which they don't use.

## Dolphin

The GameCube's and Wii's emulator isn't a RetroArch core: it's a WebAssembly port of Dolphin with a page of its own,
the Dolphin web player, which renders on its own thread with its own WebGL, needs WebAssembly JSPI (Chrome 137 or
newer, Firefox 153 or newer, not Safari) and streams discs of several GB from the browser's private file system (OPFS).
So it isn't started by Nostalgist: the game's page shows the player in a frame and drives it with messages
(`src/emulator/dolphin/`), as its `EMBEDDING.md` describes.

- **The files:** `dolphin_player.zip` holds the build's `Binaries` folder as the player needs it, packed by
  `scripts/cores/pack-dolphin.ts <Binaries folder>`, which writes its line in `SHA256SUMS`. `src/consoles/assets.ts`
  names the zip's fingerprint and the commit it was built from; a unit test checks them. The zip isn't unpacked into
  the repository: the dev server answers its files from it, and the build writes them out, in `/dolphin/<the first 16
  hex digits of the fingerprint>/`, so a browser keeps them for good and fetches a new build at its new address.
- **Isolation:** the player runs on threads, so its files are sent cross-origin isolated (COOP `same-origin`, COEP
  `require-corp`, CORP `same-origin`), as the GameCube's and Wii's pages are, and its page may be framed only by the
  app's own (`frame-ancestors 'self'`). It's on the app's own origin, so it fetches the game from the app with the
  player's session, and takes commands only from the app's pages (`?host=`).
- **Its module:** `src/emulator/dolphin/dolphin-embed.js` is the player's own module for the page that frames it,
  copied unchanged from the zip (a unit test checks it), with its types beside it.
- **Saves:** snapshots are the player's `saveState`, kept with the game's other snapshots under `dolphin`; the game's
  own save is the files `getSaves` gives (its memory card files, or a Wii title's data), kept as one zip.

## Sources

| Emulator           | Console              | Source                                                                                                                                                                                                       |
| ------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `a5200`            | Atari 5200           | [libretro/a5200](https://github.com/libretro/a5200) 40c6f2f                                                                                                                                                  |
| `prosystem`        | Atari 7800           | [libretro/prosystem-libretro](https://github.com/libretro/prosystem-libretro) 8a88014                                                                                                                        |
| `stella2014`       | Atari 2600           | [libretro/stella2014-libretro](https://github.com/libretro/stella2014-libretro) 4a7da82                                                                                                                      |
| `mupen64plus_next` | Nintendo 64          | [libretro/mupen64plus-libretro-nx](https://github.com/libretro/mupen64plus-libretro-nx) f275caf, with `mupen64plus_next_libretro.patch` and `mupen64plus_next_libretro.retroarch.patch`                      |
| `desmume`          | Nintendo DS          | [libretro/desmume](https://github.com/libretro/desmume) 95b4d79, with `desmume_libretro.patch` and `desmume2015_libretro.retroarch.patch`                                                                    |
| `dolphin`          | GameCube, Wii        | [cwmagnus/dolphin](https://github.com/cwmagnus/dolphin) `wasm-port` ef03903, the Dolphin web player's build (see above)                                                                                      |
| `desmume2015`      | Nintendo DS          | [libretro/desmume2015](https://github.com/libretro/desmume2015) 422b688, with its patches                                                                                                                    |
| `gambattelink`     | Game Boy, linked     | [libretro/gambatte-libretro](https://github.com/libretro/gambatte-libretro) b14881d, with `gambattelink_libretro.patch`, `netpacket.retroarch.patch` and `desmume2015_libretro.retroarch.patch`              |
| `melonds`          | Nintendo DS          | [libretro/melonDS](https://github.com/libretro/melonDS) 4081e83, with `melonds_libretro.patch` and `desmume2015_libretro.retroarch.patch`                                                                    |
| `melondsds`        | Nintendo DS          | [JesseTG/melonds-ds](https://github.com/JesseTG/melonds-ds) f394adb, with `melondsds_libretro.patch`, `melondsds_libretro.web.patch`, `netpacket.retroarch.patch` and `desmume2015_libretro.retroarch.patch` |
| `ppsspp`           | PlayStation Portable | EmulatorJS's copy of PPSSPP fa917eb, with its patches, its script finished by `ppsspp_libretro.finish.py`; `ppsspp_assets.zip` holds its fonts and dialog graphics                                           |

The emulators for every other console are RetroArch's official ones, packed from libretro's build server by
`scripts/retroarch-cores.ts`.

These emulators are licensed under the GPL; their source is at the links above.
