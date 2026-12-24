import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { join, relative, sep } from 'node:path'
import { nativeVersion } from '../frontend/src/update-version.js'

test('the published update matches the native build and checksum', async () => {
  const dir = 'frontend/dist/mobile-updates/'
  const release = JSON.parse(await readFile(dir + 'latest.json'))
  const gradle = await readFile('frontend/android/app/build.gradle', 'utf8')
  assert.equal(release.nativeVersion, nativeVersion)
  assert.equal(await readFile('frontend/dist-mobile/builtin-checksum.txt', 'utf8'), release.checksum)
  assert.ok(gradle.includes('versionName "' + nativeVersion + '"'))
  const zip = await readFile(dir + release.checksum + '.zip')
  assert.equal(createHash('sha256').update(zip).digest('hex'), release.checksum)
  const { unzipSync } = createRequire(new URL('../frontend/package.json', import.meta.url))('fflate')
  const files = unzipSync(zip)
  const web = 'frontend/dist'
  const entries = await readdir(web, { recursive: true, withFileTypes: true })
  const shared = entries.filter(entry => entry.isFile())
    .map(entry => relative(web, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .filter(name => !/^(sw\.js|registerSW\.js|workbox-|downloads\/|mobile-updates\/)|(^|\/)\./.test(name))
  assert.deepEqual(Object.keys(files).sort(), shared.sort())
  assert.ok(files['index.html'] && files['manifest.webmanifest'])
  for (const name of Object.keys(files)) {
    const published = await readFile('frontend/dist/' + name)
    assert.deepEqual(Buffer.from(files[name]), published, 'Update differs from website: ' + name)
    assert.deepEqual(await readFile('frontend/dist-mobile/' + name), published, 'APK differs from website: ' + name)
    assert.doesNotMatch(name, /^(sw\.js|workbox-|downloads\/|mobile-updates\/)|\.apk$/)
  }
})

const require = createRequire(
  new URL('../Backend/package.json', import.meta.url),
)

test('Vercel routes /api to Render, without changing the API path', async (t) => {
  const original = process.env.RENDER_API_ORIGIN
  t.after(() => {
    if (original === undefined) delete process.env.RENDER_API_ORIGIN
    else process.env.RENDER_API_ORIGIN = original
  })
  for (const [index, value] of [undefined, '', '   ', 'https://bhagirathi-api.onrender.com/api/'].entries()) {
    if (value === undefined) delete process.env.RENDER_API_ORIGIN
    else process.env.RENDER_API_ORIGIN = value
    const { config } = await import('../vercel.ts?default=' + index)
    assert.equal(config.rewrites[0].destination, 'https://bhagirathi-api.onrender.com/api/:path*')
  }
  process.env.RENDER_API_ORIGIN = 'https://example.onrender.com/'
  const { config } = await import('../vercel.ts?valid')
  assert.equal(config.outputDirectory, 'frontend/dist')
  assert.deepEqual(config.rewrites, [
    {
      source: '/api/:path*',
      destination: 'https://example.onrender.com/api/:path*',
    },
  ])
  for (const [index, invalid] of [
    'http://localhost',
    'https://example.org/other',
    'https://example.org?key=value',
    'https://user:pass@example.org',
  ].entries()) {
    process.env.RENDER_API_ORIGIN = invalid
    await assert.rejects(
      import('../vercel.ts?bad=' + index),
      /RENDER_API_ORIGIN/,
    )
  }
})

test('the website links a standalone web app with working icons', async () => {
  const html = await readFile('frontend/dist/index.html', 'utf8')
  assert.match(html, /rel="manifest" href="\/manifest.webmanifest"/)
  const manifest = JSON.parse(await readFile('frontend/dist/manifest.webmanifest'))
  assert.equal(manifest.display, 'standalone')
  assert.equal(manifest.start_url, '/')
  assert.ok(manifest.icons.length >= 2)
  for (const icon of manifest.icons) {
    const png = await readFile('frontend/dist' + icon.src)
    assert.equal(icon.sizes, png.readUInt32BE(16) + 'x' + png.readUInt32BE(20))
  }
})

test('the website ships the signed installer outside the offline cache', async () => {
  const apk = await readFile('mobile/release/Bhagirathi.apk')
  const { unzipSync } = require('../frontend/node_modules/fflate')
  const configPath = 'assets/capacitor.config.json'
  const files = unzipSync(apk, { filter: entry => entry.name === configPath })
  const config = JSON.parse(Buffer.from(files[configPath]).toString())
  // Existing SQLite connections use no-encryption. Starting the unrelated
  // passphrase store can prevent the plugin from loading on restored phones.
  assert.equal(config.plugins.CapacitorSQLite.androidIsEncryption, false)
  assert.deepEqual(
    await readFile('frontend/dist/downloads/Bhagirathi.apk'),
    apk,
  )
  assert.doesNotMatch(
    await readFile('frontend/dist/sw.js', 'utf8'),
    /Bhagirathi\.apk/,
  )
})

test('Render accepts the configured website and Android, and rejects other origins', async () => {
  process.env.RENDER = 'true'
  process.env.RENDER_EXTERNAL_HOSTNAME = 'bhagirathi-api.onrender.com'
  process.env.NODE_ENV = 'production'
  process.env.APP_ORIGIN = 'https://notes.vercel.app, https://localhost'
  const app = require('./src/app')
  const request = require('supertest')(app)
  for (const route of ['login', 'register']) {
    for (const origin of ['https://notes.vercel.app', 'https://localhost', 'https://bahgirathi-notes-4fc9-chi.vercel.app']) {
      // Empty credentials should reach form validation without touching MongoDB.
      await request.post('/api/auth/' + route).set('Origin', origin).send({}).expect(400)
    }
    await request.post('/api/auth/' + route)
      .set('Origin', 'https://other.vercel.app').send({})
      .expect(403, { error: 'Invalid origin.' })
  }
  assert.equal(app.get('trust proxy'), 1)
  for (const origin of ['https://notes.vercel.app', 'https://localhost']) {
    // No database in this isolated check, so readiness must return 503.
    await request
      .get('/api/health')
      .set('Origin', origin)
      .set('X-Forwarded-For', '192.0.2.1')
      .expect('Access-Control-Allow-Origin', origin)
      .expect('Cache-Control', 'no-store')
      .expect(503)
  }
  await request
    .get('/api/health')
    .set('Origin', 'https://other.vercel.app')
    .expect(403)
})
