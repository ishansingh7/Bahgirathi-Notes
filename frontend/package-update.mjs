import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { zipSync } from 'fflate'
import { nativeVersion } from './src/update-version.js'

// Package only the native WebView build. Never include APKs, env files or the web SW.
const files = {}
for (const name of ['index.html', ...(await readdir('dist-mobile/assets')).sort().map(f => 'assets/' + f)]) {
  files[name] = await readFile('dist-mobile/' + name)
}
const zip = zipSync(files, { level: 6, mtime: new Date(2020, 0, 1) })
const checksum = createHash('sha256').update(zip).digest('hex')
const dir = 'dist/mobile-updates/'
await mkdir(dir, { recursive: true })
await writeFile(dir + checksum + '.zip', zip)
await writeFile(dir + 'latest.json', JSON.stringify({ nativeVersion, checksum }))
