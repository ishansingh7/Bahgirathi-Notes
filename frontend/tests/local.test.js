import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  write,
  blank,
  read,
  uuid,
  ingest,
  resolve,
  acknowledge,
} from '../src/local.js'
import { openStore, transact } from '../src/storage.js'
const device = uuid()
test('verified image metadata does not conflict with the next offline edit', async () => {
  const owner = uuid(), id = uuid()
  const file = { attachmentId: uuid(), fileName: 'pic.jpg', checksum: 'a'.repeat(64),
    fileSize: 123, mimeType: 'image/jpeg' }
  const data = { ...blank(), files: [file] }
  await write(owner, device, id, data, 0)
  const [op] = (await read(owner)).queue
  await write(owner, device, id, { ...data, title: 'Latest' }, 1)
  await acknowledge(owner, [{
    operationId: op.operationId,
    change: { version: 1, data: { ...op.payload, files: [{ ...file, mimeType: 'image/png', fileSize: 124 }] } },
  }])
  const { queue, rows } = await read(owner)
  assert.equal(queue[0].baseVersion, 1)
  assert.equal(rows[0].syncStatus, 'pending')
  assert.equal(rows[0].data.title, 'Latest')
})
test('offline changes survive reopen, pending edits survive pull, both copies survive resolution', async () => {
  const owner = uuid(),
    id = uuid()
  const data = { ...blank(), content: 'offline' }
  await write(owner, device, id, data, 0)
  const store = openStore(owner)
  store.db.close({ disableAutoOpen: false })
  const { queue } = await read(owner)
  assert.equal(queue.length, 1)
  await write(owner, device, id, { ...data, content: 'next' }, 1)
  const change = { entityType: 'note', entityId: id, data, version: 1 }
  await acknowledge(owner, [{ operationId: queue[0].id, change }])
  const pending = (await read(owner)).queue[0]
  assert.equal(pending.baseVersion, 1)
  const conflict = {
    ...change,
    version: 2,
    data: { ...data, content: 'cloud' },
  }
  await ingest(owner, { changes: [conflict], cursor: 2 })
  assert.equal((await read(owner)).rows[0].data.content, 'next')
  await acknowledge(owner, [{ operationId: pending.id, conflict }])
  await resolve(owner, device, (await read(owner)).rows[0], 'both')
  const state = await read(owner)
  assert.deepEqual(state.rows.map((r) => r.data.content).sort(), [
    'cloud',
    'next',
  ])
  assert.equal(state.queue.length, 1)
  assert.equal((await read(uuid())).rows.length, 0)
})
test('quota failure rolls back note and queue', async () => {
  const owner = uuid()
  await assert.rejects(
    transact(owner, async (t) => {
      await t.entities.put({ id: uuid() })
      await t.syncQueue.put({ id: uuid() })
      throw new DOMException('Full', 'QuotaExceededError')
    }),
  )
  assert.equal((await read(owner)).rows.length, 0)
  assert.equal((await read(owner)).queue.length, 0)
})
test('unreadable rows are preserved and block automatic sync', async () => {
  const owner = uuid()
  await write(owner, device, uuid(), blank(), 0)
  await transact(owner, async (t) => {
    await t.meta.put({ id: 'prefs', enabled: true })
    await t.entities.put({ id: uuid(), damaged: 'recoverable fragment' })
  })
  const state = await read(owner)
  assert.equal(state.settings.enabled, false)
  assert.equal(state.rows.length, 1)
  assert.equal(state.damaged[0].damaged, 'recoverable fragment')
})
test('local list latency independent of sync', async () => {
  const owner = uuid()
  await transact(owner, (t) =>
    Promise.all(
      Array.from({ length: 200 }, () =>
        t.entities.put({
          id: uuid(),
          data: { ...blank(), content: 'a'.repeat(500) },
        }),
      ),
    ),
  )
  const samples = []
  for (let i = 0; i < 30; i++) {
    const start = performance.now()
    assert.equal((await read(owner)).rows.length, 200)
    samples.push(performance.now() - start)
  }
  console.log(
    '200 notes median/p95 (ms)',
    samples.sort((a, b) => a - b)[15],
    samples[28],
  )
})
