import { create } from 'zustand'
import { owner, deviceId, api, locked } from './api.js'
import {
  uuid,
  read,
  write,
  acknowledge,
  configure,
  ingest,
  now,
  defaults,
} from './local.js'
import { fileStore, checksum, transact, dataURL } from './storage.js'
export const useNotes = create(() => ({
  rows: [],
  queue: [],
  settings: defaults,
  busy: false,
  message: '',
  ready: false,
}))
const set = useNotes.setState
const state = useNotes.getState
const channel =
  typeof BroadcastChannel === 'function'
    ? new BroadcastChannel('notes-' + owner)
    : null
export const report = (e) => set({ message: e.message || String(e) })
export async function reload(broadcast = false) {
  const data = await read(owner)
  set({ ...data, ready: true })
  if (data.damaged.length)
    report(
      Error(
        'Some local records are unreadable. Sync is paused. Export recoverable data from Backup & sync.',
      ),
    )
  if (broadcast) channel?.postMessage('reload')
  return data
}
if (channel) channel.onmessage = () => reload().catch(report)
let timer,
  active,
  paused = false,
  failures = 0
export function schedule(ms = 250) {
  clearTimeout(timer)
  timer = setTimeout(() => sync(false), ms)
}
export async function save(id, data, version, action, type) {
  if (!version && data.files)
    data = {
      ...data,
      files: data.files.map((f) => ({ ...f, attachmentId: uuid() })),
    }
  await write(owner, deviceId, id, data, version, action, type)
  await reload(true)
  schedule()
}
export async function update(fields) {
  await configure(owner, fields)
  await reload(true)
  if (fields.auto) paused = false
  if (fields.enabled || fields.auto || fields.images) schedule(100)
}
export async function importGuest(target = owner, selection) {
  if (target === 'guest') throw Error('Sign in to move notes.')
  await locked('guest-import', async () => {
    const source = (await read('guest')).rows
    const ids = new Set((await read(target)).rows.map((r) => r.id))
    for (const row of source) {
      if (row.data.purged || ids.has(row.id)) continue
      if (
        selection &&
        !selection.some(
          (s) => s.id === row.id && s.localVersion === row.localVersion,
        )
      )
        continue
      for (const file of row.data.files || []) {
        const blob = await fileStore('guest', file.checksum)
        if ((await checksum(blob)) !== file.checksum)
          throw Error('Guest image integrity check failed.')
        await fileStore(target, file.checksum, blob)
      }
      // Commit the account copy and its queue entry before retiring the guest copy.
      await write(target, deviceId, row.id, row.data, 0, 'CREATE', row.type)
      await transact('guest', async (t) => {
        const current = await t.entities.get(row.id)
        if (current?.localVersion === row.localVersion)
          await t.entities.remove(row.id)
      })
    }
  })
  if (target === owner) {
    await reload(true)
    schedule()
  }
}
const backoff = (n) =>
  Math.min(300000, 2 ** Math.min(10, n) * 1000) * (0.75 + Math.random() / 2)
export async function download(file, small = false) {
  const key = file.checksum + (small ? '-thumb' : '')
  try {
    const blob = await fileStore(owner, key)
    if (small || (await checksum(blob)) === file.checksum) return blob
  } catch {
    /* Remote images are cached on demand. */
  }
  if (owner === 'guest') throw Error('Local image unavailable.')
  const blob = await api(
    'attachments/' + file.checksum + (small ? '/thumbnail' : ''),
  )
  if (!small && (await checksum(blob)) !== file.checksum)
    throw Error('Image checksum mismatch.')
  await fileStore(owner, key, blob)
  return blob
}
async function upload(file, force = false) {
  if (!force) {
    try {
      await api('attachments/' + file.checksum, undefined, 'HEAD')
      return
    } catch (e) {
      if (e.status !== 404) throw e
    }
  }
  let blob
  try {
    blob = await fileStore(owner, file.checksum)
    if (await checksum(blob) !== file.checksum) throw Error()
  } catch {
    throw Object.assign(
      Error('Cannot read ' + file.fileName + '. Select the original image to finish syncing this note.'),
      { status: 422, missingChecksum: file.checksum },
    )
  }
  await api('attachments/upload', blob, 'POST', true, file.checksum)
}
export async function restoreImage(op, blob) {
  const key = op.missingChecksum
  if (!op.payload.files?.some(file => file.checksum === key) ||
      blob.size > 12582912 || (await checksum(blob)) !== key)
    throw Error('That file does not match the original image. Your note is unchanged.')
  await fileStore(owner, key, blob)
  await sync()
}
async function mark(batch, err) {
  await transact(owner, async (t) => {
    for (const op of batch) {
      const current = await t.syncQueue.get(op.id)
      if (!current) continue
      const row = await t.entities.get(op.entityId)
      const permanent =
        err?.status >= 400 &&
        err.status < 500 &&
        ![408, 429].includes(err.status)
      const status = err ? (permanent ? 'failed' : 'pending') : 'syncing'
      await t.syncQueue.put({
        ...current,
        status,
        retryCount: current.retryCount + Number(!!err),
        errorMessage: err?.message || '',
        missingChecksum: err?.missingChecksum ?? null,
        nextRetryAt: err ? Date.now() + backoff(current.retryCount) : 0,
      })
      await t.entities.put({
        ...row,
        syncStatus: status,
        syncError: err?.message || '',
      })
    }
  })
}
async function pushBatch(batch, rejected) {
  const repaired = new Set()
  const pending = []
  async function reject(op, error) {
    rejected.add(op.operationId)
    await mark([op], error)
  }
  for (const op of batch) {
    try {
      for (const file of op.payload.files || []) await upload(file)
      pending.push(op)
    } catch (err) {
      if (err.status !== 422) throw err
      await reject(op, err)
    }
  }
  // Reuse operation IDs on retry. The server may have committed the first
  // notes before encountering the missing image.
  while (pending.length) {
    try {
      const results = await api('sync/push', { operations: pending })
      await acknowledge(owner, results)
      return
    } catch (err) {
      if (err.status !== 422) throw err
      const missing = err.missingImage
      const index = pending.findIndex(op => op.operationId === missing?.operationId)
      if (index < 0) {
        // Older API responses do not identify which operation was rejected.
        if (pending.length === 1) await reject(pending[0], err)
        else for (const op of pending) await pushBatch([op], rejected)
        return
      }
      const op = pending[index]
      let rejection = err
      const file = op.payload.files?.find(f => f.checksum === missing.checksum)
      if (file && !repaired.has(file.checksum)) {
        repaired.add(file.checksum)
        try {
          await upload(file, true)
          continue
        } catch (uploadError) {
          if (uploadError.status !== 422) throw uploadError
          rejection = uploadError
        }
      }
      await reject(op, rejection)
      pending.splice(index, 1)
    }
  }
}
async function run(manual) {
  let { settings, queue } = await reload()
  // Earlier clients blocked all automatic sync for an entire failed batch.
  const legacyImageFailure = settings.blocked &&
    queue.some(op => op.errorMessage === 'Required image missing.')
  if (
    owner === 'guest' ||
    !settings.enabled ||
    (!manual && (!settings.auto || (settings.blocked && !legacyImageFailure)))
  )
    return
  if (manual) failures = 0
  if (
    settings.wifi &&
    navigator.connection?.type &&
    navigator.connection.type !== 'wifi'
  )
    return set({ message: 'Waiting for Wi-Fi.' })
  if (!navigator.onLine)
    return set({ message: 'Offline · Changes are saved on this device.' })
  set({ busy: true, message: '' })
  try {
    if (legacyImageFailure) {
      await transact(owner, async t => {
        for (const op of await t.syncQueue.all()) {
          if (op.status === 'failed' && op.errorMessage === 'Required image missing.')
            await t.syncQueue.put({ ...op, status: 'pending', nextRetryAt: 0, errorMessage: '' })
        }
        const prefs = await t.meta.get('prefs')
        if (prefs) await t.meta.put({ ...prefs, blocked: false })
      })
      ;({ queue } = await reload())
    }
    if (manual && !legacyImageFailure) await configure(owner, { blocked: false })
    const status = await api('sync/status?brief=1')
    let skipped = false
    const rejected = new Set()
    while (
      queue.length &&
      !paused &&
      state().settings.enabled &&
      (manual || state().settings.auto)
    ) {
      const seen = new Set()
      const batch = []
      let size = 0
      for (const op of queue.sort((a, b) => a.localVersion - b.localVersion)) {
        if (seen.has(op.entityId)) continue
        seen.add(op.entityId)
        if (
          op.status === 'conflict' || rejected.has(op.operationId) ||
          (!manual && (op.status === 'failed' || op.nextRetryAt > Date.now()))
        )
          continue
        if (!settings.images && op.payload.files?.length) {
          skipped = true
          continue
        }
        size += JSON.stringify(op).length
        if (batch.length && size > 1400000) break
        batch.push(op)
        if (batch.length === 20) break
      }
      if (!batch.length) break
      await mark(batch)
      try {
        await pushBatch(batch, rejected)
      } catch (e) {
        await mark(batch.filter(op => !rejected.has(op.operationId)), e)
        throw e
      }
      ;({ queue, settings } = await reload(true))
    }
    let cursor = settings.cursor
    while (!paused && state().settings.enabled) {
      set({
        message:
          'Receiving changes · ' +
          cursor +
          ' of ' +
          Math.max(cursor, status.cursor),
      })
      const page = await api('sync/pull?cursor=' + cursor)
      await ingest(owner, page)
      cursor = page.cursor
      await reload(true)
      if (!page.more) break
    }
    failures = 0
    const pending = state().queue.filter(
      (op) => op.status === 'pending' && op.nextRetryAt > Date.now(),
    )
    if (pending.length)
      schedule(
        Math.min(...pending.map((op) => op.nextRetryAt - Date.now() + 100)),
      )
    if (paused || !state().settings.enabled)
      return set({ message: 'Paused. Your progress is saved.' })
    if (!state().queue.length) await configure(owner, { lastSync: now() })
    set({
      message: rejected.size
        ? 'Some images could not sync. Open Backup & sync to review the affected notes.'
        : skipped
        ? 'Notes with images are waiting for image uploads.'
        : state().queue.length
          ? 'Some changes still need attention.'
          : '',
    })
    return !state().queue.length
  } catch (e) {
    report(e)
    if (e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status))
      await configure(owner, { blocked: true })
    else
      schedule(
        Math.max(
          backoff(++failures),
          ...state().queue.map((o) => o.nextRetryAt - Date.now() + 100),
        ),
      )
  } finally {
    set({ busy: false })
    await reload(true)
  }
}
export function sync(manual = true) {
  if (active) return active.then(() => (paused ? false : sync(manual)))
  if (!active) {
    paused = false
    active = locked('sync-' + owner, () => run(manual))
      .catch(report)
      .finally(() => {
        active = null
      })
  }
  return active
}
export function pause() {
  paused = true
  return update({ auto: false })
}
// Wait outside the sync lock so a local save can still push immediately.
function watchChanges() {
  if (owner === 'guest') return () => {}
  let request, next
  function allowed() {
    const { ready, busy, settings } = state()
    const type = navigator.connection?.type
    return ready && !busy && !document.hidden && navigator.onLine &&
      settings.enabled && settings.auto && !settings.blocked && !failures &&
      !(settings.wifi && type && type !== 'wifi')
  }
  function stop() {
    clearTimeout(next)
    next = undefined
    request?.abort()
    request = undefined
  }
  function check() {
    if (!allowed()) return stop()
    if (!request && !next) next = setTimeout(listen, 500)
  }
  async function listen() {
    next = undefined
    if (!allowed()) return
    const controller = new AbortController()
    request = controller
    const timeout = setTimeout(() => controller.abort(), 30000)
    const started = Date.now()
    const cursor = state().settings.cursor
    let delay = 100
    try {
      const status = await api(
        'sync/status?brief=1&after=' + cursor, undefined,
        'GET', true, undefined, controller.signal,
      )
      if (controller.signal.aborted || !allowed()) return
      if (status.cursor > state().settings.cursor) schedule(0)
      // Older API versions return immediately. Avoid a tight request loop.
      if (Date.now() - started < 1000) delay = 4000
    } catch (error) {
      if (request !== controller) return
      delay = error.status === 429 ? 60000 : 10000
    } finally {
      clearTimeout(timeout)
      if (request === controller) {
        request = undefined
        if (allowed()) next = setTimeout(listen, delay)
      }
    }
  }
  const unsubscribe = useNotes.subscribe(check)
  window.addEventListener('offline', check)
  document.addEventListener('visibilitychange', check)
  navigator.connection?.addEventListener?.('change', check)
  check()
  return () => {
    unsubscribe()
    window.removeEventListener('offline', check)
    document.removeEventListener('visibilitychange', check)
    navigator.connection?.removeEventListener?.('change', check)
    stop()
  }
}
export function start() {
  const stopWatching = watchChanges()
  reload()
    .then(() => {
      const warning = sessionStorage.getItem('importWarning')
      if (warning) {
        sessionStorage.removeItem('importWarning')
        report(warning)
      }
      schedule(100)
    })
    .catch(report)
  const resume = () => {
    if (state().ready && !document.hidden) schedule(200)
  }
  window.addEventListener('online', resume)
  document.addEventListener('visibilitychange', resume)
  const poll = setInterval(() => {
    if (state().ready && !document.hidden && state().settings.enabled && !failures) sync(false)
  }, 60000)
  return () => {
    stopWatching()
    clearInterval(poll)
    clearTimeout(timer)
    window.removeEventListener('online', resume)
    document.removeEventListener('visibilitychange', resume)
  }
}
export async function exportNotes() {
  const { damaged, queue } = state()
  const rows = state().rows.filter((row) => !row.data.purged)
  const images = {}
  for (const row of rows)
    for (const file of row.data.files || [])
      images[file.checksum] = await dataURL(await download(file))
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ rows, images, damaged, queue })], {
      type: 'application/json',
    }),
  )
  a.download = 'Bhagirathi-' + now().slice(0, 10) + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
