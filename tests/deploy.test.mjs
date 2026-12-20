import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const require = createRequire(
  new URL('../Backend/package.json', import.meta.url),
)

test('Vercel routes /api to Render, without changing the API path', async () => {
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
    '',
    'http://localhost',
    'https://example.org/api',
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
  process.env.NODE_ENV = 'production'
  process.env.APP_ORIGIN = 'https://notes.vercel.app, https://localhost'
  const app = require('./src/app')
  const request = require('supertest')(app)
  for (const route of ['login', 'register']) {
    for (const origin of ['https://notes.vercel.app', 'https://localhost']) {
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
