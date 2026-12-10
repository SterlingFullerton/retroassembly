import { spawn } from 'node:child_process'
// Runs the built server (dist/retroassembly, or its .exe on Windows), started through Node rather than directly: a
// shell can't run a file with no extension, and on Windows the binary needs its extension anyway (see build-server)
import path from 'node:path'

const binary = path.join('dist', process.platform === 'win32' ? 'retroassembly.exe' : 'retroassembly')
const server = spawn(binary, process.argv.slice(2), { stdio: 'inherit' })
// The server handles SIGINT and SIGTERM itself (see server/cmd/retroassembly), shutting down gracefully; these only
// pass them on when this is started as a child of something else, like a test runner
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.kill(signal))
}
server.on('error', (error) => {
  console.error(`The server couldn't start: ${error.message}, so build it first with pnpm build`)
  process.exit(1)
})
server.on('exit', (code, signal) => process.exit(signal ? 1 : (code ?? 0)))
