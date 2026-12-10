// Builds the Go server into dist/, next to the browser app. On Windows the binary gets a .exe extension: without
// one, nothing will run it — a shell won't resolve it, and Node's spawn appends .exe while searching for the program
import path from 'node:path'
import { $ } from 'execa'

// Resolved from this script's folder, as `go -C server` builds relative to server/ rather than here
const binary = path.resolve(
  import.meta.dirname,
  '..',
  'dist',
  process.platform === 'win32' ? 'retroassembly.exe' : 'retroassembly',
)
await $`go -C server build -tags nodynamic -o ${binary} ./cmd/retroassembly`
