import { createHash } from 'node:crypto'
import {
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { zipSync } from 'fflate'
import { nativeVersion } from './src/update-version.js'

// Vite compiled the frontend once. Copy the same files into Capacitor and
// the update archive, excluding browser-only distribution files.
const root = await realpath(import.meta.dirname)
const web = join(root, 'dist')
const mobile = join(root, 'dist-mobile')
await mkdir(mobile, { recursive: true })
if ((await realpath(mobile)) !== mobile)
  throw Error('Unexpected Android staging directory')
await rm(mobile, { recursive: true })
await mkdir(mobile)
const files = {}
async function copyShared(dir = '') {
  const entries = await readdir(join(web, dir), { withFileTypes: true })
  for (const entry of entries.sort((a, b) =>
    a.name.localeCompare(b.name, 'en'),
  )) {
    const name = dir + entry.name
    if (
      entry.name.startsWith('.') ||
      /^(downloads|mobile-updates|sw\.js|registerSW\.js|workbox-.*\.js)$/.test(
        name,
      )
    )
      continue
    if (entry.isDirectory()) await copyShared(name + '/')
    else if (entry.isFile()) {
      const dest = join(mobile, name)
      await mkdir(dirname(dest), { recursive: true })
      files[name] = await readFile(join(web, name))
      await writeFile(dest, files[name])
    }
  }
}
await copyShared()
const zip = zipSync(files, { level: 6, mtime: new Date(2020, 0, 1) })
const checksum = createHash('sha256').update(zip).digest('hex')
// Only the APK needs this marker. Downloaded bundles have a version in Capacitor.
await writeFile(join(mobile, 'builtin-checksum.txt'), checksum)
const dir = join(web, 'mobile-updates')
await mkdir(dir, { recursive: true })
await writeFile(join(dir, checksum + '.zip'), zip)
await writeFile(
  join(dir, 'latest.json'),
  JSON.stringify({ nativeVersion, checksum }),
)
