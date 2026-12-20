import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, configure, read, uuid, write } from '../src/local.js'
import { checksum, transact } from '../src/storage.js'

test('an old 422 batch recovers other notes and waits only for the correct original', async () => {
  const owner = uuid(), device = uuid(), photo = uuid(), text = uuid()
  const original = new Blob(['photo'])
  const key = await checksum(original)
  const file = { attachmentId: uuid(), fileName: 'photo.png', checksum: key }
  await write(owner, device, photo, { ...blank(), files: [file] }, 0)
  await write(owner, device, text, { ...blank(), title: 'Unaffected' }, 0)
  await configure(owner, { blocked: true })
  await transact(owner, async t => {
    for (const op of await t.syncQueue.all())
      await t.syncQueue.put({ ...op, status: 'failed', errorMessage: 'Required image missing.' })
  })
  globalThis.window = new EventTarget()
  globalThis.BroadcastChannel = undefined
  Object.defineProperty(globalThis, 'localStorage', { value: {
    getItem: k => k === 'account' ? owner : device, setItem() {},
  } })
  Object.defineProperty(navigator, 'onLine', { value: true })
  let uploaded = false
  const pushed = []
  globalThis.fetch = async (url, options) => {
    if (url === '/api/auth/refresh') return Response.json({ userId: owner, access: 'test' })
    if (url.includes('/sync/status')) return Response.json({ cursor: 0 })
    if (url.includes('/sync/pull')) return Response.json({ changes: [], cursor: 0 })
    if (options.method === 'HEAD') return new Response(null, { status: 404 })
    if (url.endsWith('/attachments/upload')) {
      assert.equal(await checksum(options.body), key)
      uploaded = true
      return new Response(null, { status: 204 })
    }
    assert.equal(url, '/api/sync/push')
    const { operations } = JSON.parse(options.body)
    return Response.json(operations.map(op => {
      if (op.entityId === photo) assert.ok(uploaded)
      pushed.push(op.entityId)
      return { operationId: op.operationId, change: {
        entityId: op.entityId, entityType: 'note', version: 1, data: op.payload,
      } }
    }))
  }
  const { sync, restoreImage } = await import('../src/sync.js')
  assert.equal(await sync(false), false)
  assert.deepEqual(pushed, [text])
  const { queue, settings } = await read(owner)
  assert.equal(settings.blocked, false)
  assert.equal(queue.length, 1)
  assert.equal(queue[0].missingChecksum, key)
  await assert.rejects(restoreImage(queue[0], new Blob(['wrong'])), /does not match/)
  assert.equal(uploaded, false)
  await restoreImage(queue[0], original)
  assert.deepEqual(pushed, [text, photo])
  assert.equal((await read(owner)).queue.length, 0)
})
