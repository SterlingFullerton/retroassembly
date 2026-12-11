# Emulators built for this fork

RetroArch's official browser build has no emulator for these consoles, so they're built here from libretro's source
with Emscripten 3.1.74 and RetroArch 9b56a92, and shipped with the app. Each `<core>_libretro.zip` holds the
`.js` and `.wasm` the build produces; patches, where a core needs them, sit beside it.

Each zip's fingerprint is in `SHA256SUMS`, which a unit test checks, so a rebuilt zip goes in with its new line. The
game service (`nas-games`) builds melonDS for the server from the same commit with a copy of `melonds_libretro.patch`
(`nas-games/patches/melonds.patch`); the same test checks that the two patches and commits match.

melonDS DS is the DS's emulator by default, and the one linked DS games run: every player's DS runs on the host's
computer, each in a frame of its own, and the page passes their wireless packets between them. All three are built by
`scripts/build-melondsds-web.sh` in retroassembly-custom-cores, with C++ exceptions, against RetroArch's own
libretro-common: `melondsds_libretro.zip` plainly, for playing alone; `melondsds_linked_libretro.zip` with Asyncify,
which the bridge needs (`netpacket_start`, `Module.onNetpacket`, `Module.netpacketReceive`, described in that repo's
readme) and which makes every frame slower; and `melondsds_linked_threads_libretro.zip`, the linked one on a thread of
its own (RetroArch's `PROXY_TO_PTHREAD`, with its sound's script, `.aw.js`, in the zip), which the consoles in frames
run where their frame is cross-origin isolated. A browser may run a frame on the thread of the page that shows it
(Firefox does, for a frame on the page's site), and every console then shared that one thread; on a thread of its own a
console leaves the page's alone, and its packets go by a worker and two queues in its memory, not by the frame's
thread (see `src/emulator/linked-ds/relay.ts`). The bridge it was built with, which has those queues, is
`melondsds_linked_threads_libretro.retroarch.patch`; the two other builds' bridge is the same on a page's own thread.

Gambatte with a link cable (`gambattelink`) is for linked Game Boy and Game Boy Color games: both players' Game Boys
run on the host's computer, the second in a frame of its own, and the page passes the cable's bytes between them. It's
built by `scripts/build-gambattelink-web.sh` in retroassembly-custom-cores, whose readme describes the cable and its
timing: with Asyncify, and the same netpacket bridge as melonDS DS, a little extended
(`gambattelink_libretro.retroarch.patch`; melonDS DS was built with the bridge as `melondsds_libretro.retroarch.patch`
has it).

| Emulator           | Console              | Source                                                                                                                                                                                                                |
| ------------------ | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `a5200`            | Atari 5200           | [libretro/a5200](https://github.com/libretro/a5200) 40c6f2f                                                                                                                                                           |
| `prosystem`        | Atari 7800           | [libretro/prosystem-libretro](https://github.com/libretro/prosystem-libretro) 8a88014                                                                                                                                 |
| `stella2014`       | Atari 2600           | [libretro/stella2014-libretro](https://github.com/libretro/stella2014-libretro) 4a7da82                                                                                                                               |
| `mupen64plus_next` | Nintendo 64          | [libretro/mupen64plus-libretro-nx](https://github.com/libretro/mupen64plus-libretro-nx) f275caf, with `mupen64plus_next_libretro.patch` and `mupen64plus_next_libretro.retroarch.patch`                               |
| `desmume`          | Nintendo DS          | [libretro/desmume](https://github.com/libretro/desmume) 95b4d79, with `desmume_libretro.patch` and `desmume2015_libretro.retroarch.patch`                                                                             |
| `desmume2015`      | Nintendo DS          | [libretro/desmume2015](https://github.com/libretro/desmume2015) 422b688, with its patches                                                                                                                             |
| `gambattelink`     | Game Boy, linked     | [libretro/gambatte-libretro](https://github.com/libretro/gambatte-libretro) b14881d, with `gambattelink_libretro.patch`, `gambattelink_libretro.retroarch.patch` and `desmume2015_libretro.retroarch.patch`           |
| `melonds`          | Nintendo DS          | [libretro/melonDS](https://github.com/libretro/melonDS) 4081e83, with `melonds_libretro.patch` and `desmume2015_libretro.retroarch.patch`                                                                             |
| `melondsds`        | Nintendo DS          | [JesseTG/melonds-ds](https://github.com/JesseTG/melonds-ds) f394adb, with `melondsds_libretro.patch`, `melondsds_libretro.web.patch`, `melondsds_libretro.retroarch.patch` and `desmume2015_libretro.retroarch.patch` |
| `ppsspp`           | PlayStation Portable | EmulatorJS's copy of PPSSPP fa917eb, with its patches; `ppsspp_assets.zip` holds its fonts and dialog graphics                                                                                                        |

The emulators for every other console are RetroArch's official ones, packed from libretro's build server by
`scripts/retroarch-cores.ts`.

These emulators are licensed under the GPL; their source is at the links above.
