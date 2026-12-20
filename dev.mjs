import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const health = 'http://127.0.0.1:4000/api/health'
async function ready() {
  try {
    const response = await fetch(health, { signal: AbortSignal.timeout(1500) })
    return response.ok && response.headers.get('X-Bhagirathi-Service') === 'api' &&
      (await response.json()).status === 'ready'
  } catch {
    return false
  }
}

function start(dir, entry, args = []) {
  return spawn(process.execPath, [entry, ...args], { cwd: dir, stdio: 'inherit' })
}

// Both child processes share the terminal and receive Ctrl+C directly.
if (!(await ready())) {
  const api = start('Backend', 'server.js')
  while (!(await ready())) {
    if (api.exitCode !== null || api.signalCode) {
      throw Error('API startup failed. Check the backend output above.')
    }
    await delay(500)
  }
}
console.log('Bhagirathi API ready on port 4000.')
const web = await fetch('http://localhost:5173/api/health', {
  signal: AbortSignal.timeout(2000),
}).catch(() => null)
if (web?.ok && web.headers.get('X-Bhagirathi-Service') === 'api') {
  console.log('Web app already running at http://localhost:5173/')
} else {
  const vite = start('frontend', 'node_modules/vite/bin/vite.js', ['--strictPort'])
  vite.on('exit', (code) => { process.exitCode = code ?? 0 })
}
