import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stage, activate } from '../src/updates.js'
import { nativeVersion } from '../src/update-version.js'

function fixture() {
  const data = new Map()
  const storage = {
    getItem: key => data.get(key),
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
const respond = (release = { nativeVersion, checksum }) =>
  async () => ({ ok: true, json: async () => release })

test('a web update waits for next launch and a rollback does not cause a loop', async () => {
  const { storage, events, updater } = fixture()
  await stage(updater, storage, respond())
  await stage(updater, storage, respond())
  assert.deepEqual(events, [
    'https://bahgirathi-notes-4fc9-chi.vercel.app/mobile-updates/' + checksum + '.zip',
  ])
  await activate(updater, storage)
  assert.equal(events[1], 'pending')
  await stage(updater, storage, respond())
  assert.equal(events.length, 2)
  await stage(updater, storage, respond({ nativeVersion, checksum: 'b'.repeat(64) }))
  assert.equal(events.length, 3)
})

test('wrong native version, invalid paths and corrupt downloads never activate', async () => {
  const { storage, events, updater } = fixture()
  await stage(updater, storage, respond({ nativeVersion: '0.1.0', checksum }))
  await stage(updater, storage, respond({ nativeVersion, checksum: '../invalid' }))
  updater.download = async o => ({ ...o, id: 'bad', checksum: 'corrupt' })
  await stage(updater, storage, respond())
  await activate(updater, storage)
  assert.deepEqual(events, [])
})
