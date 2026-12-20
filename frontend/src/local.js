import { transact } from './storage.js'
export const uuid = () => crypto.randomUUID()
export const now = () => new Date().toISOString()
export const blank = () => ({
  title: '',
  content: '',
  createdAt: now(),
  updatedAt: now(),
  files: [],
  labels: [],
  color: 'paper',
  textColor: 'ink',
  fontSize: 16,
})
export const defaults = {
  enabled: false,
  auto: true,
  images: true,
  wifi: false,
  cursor: 0,
  id: 'prefs',
}
export const prefs = async (t, owner) => ({
  ...defaults,
  enabled: owner !== 'guest',
  ...(await t.meta.get('prefs')),
})
export async function configure(owner, fields) {
  return transact(owner, async (t) =>
    t.meta.put({ ...(await prefs(t, owner)), ...fields }),
  )
}
export async function enqueue(t, row, deviceId, operationType, baseVersion) {
  const id = uuid()
  const op = {
    id,
    operationId: id,
    entityId: row.id,
    entityType: row.type,
    operationType,
    payload: row.data,
    baseVersion: baseVersion ?? row.serverVersion,
    deviceId,
    createdAt: now(),
    retryCount: 0,
    nextRetryAt: 0,
    status: 'pending',
    errorMessage: '',
    localVersion: row.localVersion,
  }
  await t.syncQueue.put(op)
  row.syncStatus = 'pending'
  await t.entities.put(row)
}
export async function write(
  owner,
  deviceId,
  id,
  data,
  expected,
  action = 'UPDATE',
  type = 'note',
) {
  return transact(owner, async (t) => {
    const old = await t.entities.get(id)
    if ((old?.localVersion ?? 0) !== expected)
      throw Error(
        'This note changed while open. Save as a new copy to keep your edits.',
      )
    if (old?.conflict)
      throw Error('Resolve the conflict in Backup & sync first.')
    const stamp = now()
    const row = {
      ...old,
      id,
      type,
      data: { ...data, updatedAt: stamp },
      localVersion: expected + 1,
      lastModifiedAt: stamp,
      deviceId,
      serverVersion: old?.serverVersion || 0,
      syncStatus: 'local',
      syncError: '',
    }
    if (owner === 'guest') await t.entities.put(row)
    else await enqueue(t, row, deviceId, old ? action : 'CREATE')
    return row
  })
}
export async function read(owner) {
  return transact(owner, async (t) => {
    const rows = await t.entities.all()
    const queue = await t.syncQueue.all()
    const valid = (r) =>
      r.data &&
      typeof r.data.title === 'string' &&
      typeof r.data.content === 'string' &&
      typeof r.data.updatedAt === 'string' &&
      Array.isArray(r.data.files ?? []) &&
      Array.isArray(r.data.labels ?? [])
    const damaged = rows.filter((r) => !valid(r))
    const invalid = queue.filter(
      (q) => !q.operationId || !valid({ data: q.payload }),
    )
    const settings = await prefs(t, owner)
    if (damaged.length || invalid.length) {
      settings.enabled = false
      settings.blocked = true
    }
    return {
      rows: rows.filter(valid),
      queue: queue.filter((q) => !invalid.includes(q)),
      settings,
      damaged: [...damaged, ...invalid],
    }
  })
}
function remoteRow(change, old) {
  return {
    id: change.entityId,
    type: change.entityType,
    data: change.data,
    localVersion: (old?.localVersion || 0) + 1,
    serverVersion: change.version,
    syncStatus: 'synced',
    lastSyncedAt: now(),
    lastModifiedAt: change.data.updatedAt,
    syncError: '',
  }
}
function comparable(key, value) {
  // Size and format come from verified bytes. A corrected phone label is not
  // a remote edit, but a different attachment, checksum or filename still is.
  if (key === 'files' && Array.isArray(value))
    return JSON.stringify(value.map(f => [f.attachmentId, f.checksum, f.fileName]))
  return JSON.stringify(value)
}
export async function acknowledge(owner, results) {
  await transact(owner, async (t) => {
    for (const { operationId, change, conflict } of results) {
      const op = await t.syncQueue.get(operationId)
      if (!op) continue
      const row = await t.entities.get(op.entityId)
      if (conflict) {
        await t.entities.put({ ...row, syncStatus: 'conflict', conflict })
        await t.syncQueue.put({ ...op, status: 'conflict' })
        continue
      }
      await t.syncQueue.remove(operationId)
      const rest = (await t.syncQueue.all())
        .filter((x) => x.entityId === row.id)
        .sort((a, b) => a.localVersion - b.localVersion)
      if (rest.length) {
        // A server-side merge may have added fields that later local edits never saw.
        if (
          JSON.stringify(change.data) !== JSON.stringify(op.payload) &&
          Object.keys(change.data).some(
            (k) =>
              k !== 'updatedAt' &&
              comparable(k, change.data[k]) !== comparable(k, op.payload[k]),
          )
        ) {
          await t.entities.put({
            ...row,
            syncStatus: 'conflict',
            conflict: change,
          })
          await t.syncQueue.put({ ...rest[0], status: 'conflict' })
        } else {
          await t.syncQueue.put({ ...rest[0], baseVersion: change.version })
          await t.entities.put({
            ...row,
            serverVersion: change.version,
            syncStatus: 'pending',
          })
        }
      } else await t.entities.put(remoteRow(change, row))
    }
  })
}
export async function ingest(owner, page) {
  await transact(owner, async (t) => {
    const settings = await prefs(t, owner)
    for (const change of page.changes) {
      const row = await t.entities.get(change.entityId)
      if (row && row.serverVersion >= change.version) continue
      if (row && row.syncStatus !== 'synced') {
        if (row.conflict && row.conflict.version < change.version)
          await t.entities.put({ ...row, conflict: change })
        continue
      }
      await t.entities.put(remoteRow(change, row))
    }
    await t.meta.put({
      ...settings,
      cursor: Math.max(settings.cursor, page.cursor),
    })
  })
}
export async function resolve(owner, deviceId, row, choice, merged) {
  await transact(owner, async (t) => {
    const current = await t.entities.get(row.id)
    if (current.conflict?.version !== row.conflict.version)
      throw Error('Cloud version changed. Review it again.')
    // Save superseded operations for recovery after an explicit resolution.
    for (const op of await t.syncQueue.all())
      if (op.entityId === row.id) {
        await t.meta.put({ ...op, id: 'resolved-' + op.id })
        await t.syncQueue.remove(op.id)
      }
    const cloud = remoteRow(
      { ...row.conflict, entityId: row.id, entityType: row.type },
      row,
    )
    if (choice === 'cloud' || choice === 'both') await t.entities.put(cloud)
    if (choice !== 'cloud') {
      const copy = choice === 'both'
      const data = {
        ...row.data,
        updatedAt: now(),
        ...(choice === 'merge' ? { content: merged } : {}),
      }
      if (copy && data.files)
        data.files = data.files.map((file) => ({
          ...file,
          attachmentId: uuid(),
        }))
      await enqueue(
        t,
        {
          ...cloud,
          id: copy ? uuid() : row.id,
          serverVersion: copy ? 0 : cloud.serverVersion,
          data,
        },
        deviceId,
        copy ? 'CREATE' : 'UPDATE',
      )
    }
  })
}
