import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stage, activate, applyUpdate } from '../src/updates.js'
import { nativeVersion } from '../src/update-version.js'

function fixture() {
  const data = new Map()
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  }
  const events = []
  const updater = {
    current: async () => ({ bundle: { id: 'builtin' } }),
    download: async options => {
      events.push(options.url)
      return { ...options, id: 'pending' }
    },
    set: async ({ id }) => events.push(id),
  }
  return { events, storage, updater }
}
const checksum = 'a'.repeat(64)
test('an APK already shipping the current bundle does not prompt for a restart', async () => {
  const { updater, storage, events } = fixture()
  assert.equal(await stage(updater, storage, respond(), checksum), undefined)
  assert.deepEqual(events, [])
  assert.ok(await stage(updater, storage, respond(), 'b'.repeat(64)))
})
const respond = (release = { nativeVersion, checksum }) =>
  async () => ({ ok: true, json: async () => release })

test('a newer verified deployment replaces an older pending update', async () => {
  const { storage, events, updater } = fixture()
  await stage(updater, storage, respond())
  updater.download = async options => ({ ...options, id: 'newest' })
  updater.delete = async ({ id }) => events.push('removed ' + id)
  await stage(updater, storage, respond({ nativeVersion, checksum: 'c'.repeat(64) }))
  await activate(updater, storage)
  assert.deepEqual(events.slice(1), ['removed pending', 'newest'])
})

test('Update now restarts only for the verified Android package still on disk', async (t) => {
  const { storage, events, updater } = fixture()
  const version = await stage(updater, storage, respond())
  for (const [key, value] of Object.entries({
    localStorage: storage,
    location: { reload: () => events.push('restart') },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original)
      else delete globalThis[key]
    })
  }
  await assert.rejects(applyUpdate('stale'), /no longer available/)
  await applyUpdate(version)
  await activate(updater, storage)
  assert.deepEqual(events.slice(1), ['restart', 'pending'])
  await assert.rejects(applyUpdate(version), /no longer available/)
})

test('a web update waits for next launch and a rollback does not cause a loop', async () => {
  const { storage, events, updater } = fixture()
  assert.equal(await stage(updater, storage, respond()), nativeVersion + '-web.' + checksum)
  assert.equal(await stage(updater, storage, respond()), nativeVersion + '-web.' + checksum)
  assert.deepEqual(events, [
    'https://bahgirathi-notes-4fc9-chi.vercel.app/mobile-updates/' + checksum + '.zip',
  ])
  await activate(updater, storage)
  assert.equal(events[1], 'pending')
  await assert.rejects(stage(updater, storage, respond()), /did not start/)
  assert.equal(events.length, 2)
  assert.ok(await stage(updater, storage, respond({ nativeVersion, checksum: 'b'.repeat(64) })))
  assert.equal(events.length, 3)
})

test('wrong native version, invalid paths and corrupt downloads never activate', async () => {
  const { storage, events, updater } = fixture()
  await stage(updater, storage, respond({ nativeVersion: '0.1.0', checksum }))
  await assert.rejects(stage(updater, storage, async () => ({ ok: false })), /unavailable/)
  await assert.rejects(stage(updater, storage, respond({ nativeVersion, checksum: '../invalid' })), /checksum/)
  updater.download = async o => ({ ...o, id: 'bad', checksum: 'corrupt' })
  await assert.rejects(stage(updater, storage, respond()), /verification failed/)
  await activate(updater, storage)
  assert.deepEqual(events, [])
})

test('new Android versions offer the official APK without staging incompatible code', async () => {
  const { installerUrl } = await import('../src/updates.js')
  const { storage, events, updater } = fixture()
  const major = Number(nativeVersion.split('.')[0])
  const target = (major + 1) + '.0.0'
  assert.deepEqual(await stage(updater, storage, respond({
    nativeVersion: target, checksum, url: 'https://example.invalid/app.apk',
  })), { installer: target })
  assert.equal(installerUrl, 'https://bahgirathi-notes-4fc9-chi.vercel.app/downloads/Bhagirathi.apk')
  assert.equal(await stage(updater, storage, respond({ nativeVersion: '0.9.9', checksum })), undefined)
  for (const version of ['99.0.0/path', null, 'not-a-version']) {
    await assert.rejects(stage(updater, storage, respond({ nativeVersion: version, checksum })), /Invalid release version/)
  }
  await activate(updater, storage)
  assert.deepEqual(events, [])
})
