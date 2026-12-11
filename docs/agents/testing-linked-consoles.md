# Testing linked (two-console) games live

How to drive a real two-console linked session (e.g. Mario Kart DS over emulated wireless) from a script, and the
discipline that makes the results trustworthy. Learned the hard way during the MK DS head-to-head work.

## Launching a session

- The dev server serves each console frame its own origin (`c1.localhost:8000`), so frames are cross-origin and
  site-isolated. Everything crosses via `postMessage` with the `event.source !== parent` guard — delivery has worked
  perfectly every time; never suspect it first.
- On the dev server, `?linked=2` on a game page starts a two-console linked session with no invitation. That is the
  solo test harness.
- Boot takes ~2 minutes (two emulators + ROM). Poll or wait before touching anything.
- Patch `document.hasFocus` to always return true right after boot: the use-save-on-hide behavior pauses the
  emulator and opens a menu on blur, which times out the DS wireless link (communication error) the moment any
  window other than Chrome gets focus.

## Driving a scriptable session

Use a command-file loop (`tmp-ds-vs.mjs` is the reference): the script runs `page.waitForTimeout` between reads of a
jsonl file and executes appended commands — `key`/`hseq` (host keyboard), `g`/`gseq` (guest postMessage input),
`shot`/`gshot`/`full` (screenshots), `js` (arbitrary `page.evaluate`). Batch multiple commands per line-write so
time-sensitive sequences run in one tick with precise hold times.

Input paths, by console:

- **Host**: physical keyboard events into the page (defaults in `src/constants/preference.ts`: arrows = d-pad,
  X = A, Z = B, Enter = start, Q/W = L/R), or `globalThis.linkedSession().input(0, button, down)`.
- **Guest**: `console-frame:input` postMessage into the frame. The app deliberately never gives the guest panel the
  user's pointer or keyboard (`respondToGlobalEvents: false`), so a human at the keyboard and a script can't fight
  over one console.

## Verification discipline (the part that matters)

1. **Known state, then input, then diff.** Screenshot, confirm which screen you're on, send input, screenshot again.
   Inputs fired at an assumed screen produce false verdicts — an entire session was lost to "arrow keys don't work"
   conclusions drawn while the game was mid-race, and another to a phantom auto-race that swallowed several tests.
2. **Pick an unambiguous state transition as the probe.** Menu highlight movement (pause menu, title menu) is
   binary and readable at native size. Gameplay footage is not.
3. **Silent no-ops are the dominant failure mode.** Input APIs that return quietly on bad input (nostalgia's
   `pressDown` looks up `input_player1_<button>` in the live RetroArch config and does nothing if absent) need a
   probe that can prove failure, not just the happy path. Post a diagnostic message _into the frame_ and dump what
   the failing call actually sees (`getKeyboardCode`, handler counts, config contents). Two rounds of in-frame
   probes found `codeA=undefined` after four sessions of guessing.
4. **Same code path ≠ same behavior.** Host and guest run identical `pressDown` code in different environments
   (iframe, different live config files — RetroArch rewrites the config nostalgia wrote at launch). Test each
   console independently even when the code is shared.
5. **Legibility is part of the harness.** The app keeps a friend's console hidden on the host's page, so show it from
   the script for the screenshots (`document.querySelector('[data-linked-consoles]').style.opacity = '1'`) and
   screenshot each console on its own. Per-console screenshots turned an undiagnosable "input is broken" into a
   one-line root cause.
6. **Remove diagnostics when done.** TEMP DIAGNOSTIC blocks stay out of commits; verify with `tsc` and `git diff`
   that only intended changes remain.

## Gotchas

- RetroArch overwrites the emulator FS's `retroarch.cfg` after nostalgia writes it, so anything the app stores
  there for input purposes must be carried by the app itself (see `toKeyCode`/`getButtonCodes` in
  `src/emulator/linked-ds/console-frame.ts`), not read back from the file.
- `pad` (on-screen gamepad) commands need the virtual pad actually visible; its button DOM ids are `useId`-
  generated, so target by the visible-buttons toggle or by position, not by id.
- MK DS drops some ROM/save combinations straight into an auto-race on boot; poll the screen before assuming the
  title.
