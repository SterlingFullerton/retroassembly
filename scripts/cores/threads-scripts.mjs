// Makes a threaded RetroArch build's script startable from a copy of itself (a Blob the page made), as the app starts
// every emulator: built, it starts its threads from its own file's address and its sound from the file beside it, which
// a copy has neither of. The page says where they are instead: Module.mainScriptUrlOrBlob (the script, as an address)
// and Module.audioWorkletScript. Each place must be found exactly once, or the build has changed and this needs to be
// looked at again.
// `node threads-scripts.mjs <the build's .js>`, with its .aw.js beside it; run by build-melondsds.sh
import fs from 'node:fs'

const [file] = process.argv.slice(2)
const name = file.split('/').at(-1)
let script = fs.readFileSync(file, 'utf8')

function replaceOnce(from, to) {
  const parts = script.split(from)
  if (parts.length !== 2) {
    throw new Error(`${name}: expected one ${from}, found ${parts.length - 1}`)
  }
  script = parts.join(to)
}

const own = `new URL("${name}",import.meta.url)`
replaceOnce(`new Worker(${own},`, `new Worker(Module["mainScriptUrlOrBlob"]||${own},`)
const sound = `"${name.replace(/\.js$/u, '.aw.js')}"`
replaceOnce(`addModule(${sound})`, `addModule(Module["audioWorkletScript"]||${sound})`)
// On its thread RetroArch runs a turn of its loop "immediately", which Emscripten makes of a message the thread posts
// to the page and the page posts back: every turn would wait for the page's thread, the one thing the emulator has a
// thread of its own not to do. The thread posts the message to itself instead. (On the page nothing changes: the app
// takes this declaration out and gives the page its own.)
replaceOnce(
  'var setImmediate;',
  `var setImmediate;
if (typeof WorkerGlobalScope != "undefined") {
  setImmediate = (() => {
    const { port1, port2 } = new MessageChannel();
    const waiting = [];
    port1.onmessage = () => waiting.shift()();
    return (func) => {
      waiting.push(func);
      port2.postMessage(0);
    };
  })();
}`,
)
// The app takes the script's module from where the script says it's ready, the first place it finds: here that's
// where a thread says so, which the page never runs, and the page was left a copy of the module made as it started,
// that nothing the emulator set up afterwards (its link's way in) showed on. The thread says so in other words
replaceOnce(
  'if(ENVIRONMENT_IS_PTHREAD||ENVIRONMENT_IS_WASM_WORKER){readyPromiseResolve(Module);',
  'if(ENVIRONMENT_IS_PTHREAD||ENVIRONMENT_IS_WASM_WORKER){readyPromiseResolve(Module,0);',
)
fs.writeFileSync(file, script)

// The sound's script runs where there's no `performance`, and Emscripten before 4.0.4 asks it the time there whenever
// the emulator's thread holds the sound buffer's lock as the sound comes for it (RetroArch's AudioWorklet driver):
// that threw, the sound stopped for good, and the emulator with it, waiting for room in the buffer. It's given a clock
const soundFile = file.replace(/\.js$/u, '.aw.js')
const clock =
  'if(typeof performance=="undefined"){globalThis.performance={timeOrigin:Date.now(),now(){return Date.now()-this.timeOrigin}}}'
fs.writeFileSync(soundFile, `${clock}\n${fs.readFileSync(soundFile, 'utf8')}`)
