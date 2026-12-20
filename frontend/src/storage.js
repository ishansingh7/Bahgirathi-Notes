import Dexie from 'dexie'
import { Capacitor } from '@capacitor/core'
export const native = Capacitor.isNativePlatform()
const names = ['entities', 'syncQueue', 'meta']
const databases = new Map()
export function openStore(owner) {
  if (!databases.has(owner))
    databases.set(owner, native ? sqlite(owner) : web(owner))
  return databases.get(owner)
}
function web(owner) {
  const db = new Dexie('Bhagirathi-' + owner)
  db.version(1).stores({
    entities: 'id',
    syncQueue: 'id,entityId,status',
    meta: 'id',
    blobs: 'id',
  })
  const tables = Object.fromEntries(
    names.map((key) => [
      key,
      {
        get: (id) => db[key].get(id),
        put: (value) => db[key].put(value),
        remove: (id) => db[key].delete(id),
        all: () => db[key].toArray(),
      },
    ]),
  )
  return { db, run: (fn) => db.transaction('rw', names, () => fn(tables)) }
}
let connectionReady
async function initSQLite() {
  const { SQLiteConnection, CapacitorSQLite } =
    await import('@capacitor-community/sqlite')
  const connection = new SQLiteConnection(CapacitorSQLite)
  // A WebView reload resets the JS connection map, but Android can retain
  // handles from the previous session. Reconcile once before opening any DB.
  await connection.checkConnectionsConsistency()
  return connection
}
async function sqlite(owner) {
  connectionReady ??= initSQLite()
  const connection = await connectionReady
  const db = await connection.createConnection(
    'Bhagirathi' + owner,
    false,
    'no-encryption',
    1,
    false,
  )
  await db.open()
  await db.execute(
    names
      .map(
        (name) =>
          'CREATE TABLE IF NOT EXISTS ' +
          name +
          ' (id TEXT PRIMARY KEY, value TEXT NOT NULL);',
      )
      .join('\n'),
  )
  const tables = Object.fromEntries(
    names.map((name) => [
      name,
      {
        async get(id) {
          const row = (
            await db.query('SELECT value FROM ' + name + ' WHERE id=?', [id])
          ).values[0]
          return row && JSON.parse(row.value)
        },
        async all() {
          return (await db.query('SELECT value FROM ' + name)).values.map(
            (row) => {
              try {
                return JSON.parse(row.value)
              } catch {
                return { id: row.id, damaged: row.value }
              }
            },
          )
        },
        put: (value) =>
          db.run(
            'INSERT OR REPLACE INTO ' + name + ' VALUES (?,?)',
            [value.id, JSON.stringify(value)],
            false,
          ),
        remove: (id) =>
          db.run('DELETE FROM ' + name + ' WHERE id=?', [id], false),
      },
    ]),
  )
  let tail = Promise.resolve()
  return {
    run(fn) {
      const next = tail.then(async () => {
        await db.beginTransaction()
        try {
          const result = await fn(tables)
          await db.commitTransaction()
          return result
        } catch (e) {
          await db.rollbackTransaction()
          throw e
        }
      })
      tail = next.catch(() => {})
      return next
    },
  }
}
export async function transact(owner, fn) {
  return (await openStore(owner)).run(fn)
}
export async function checksum(blob) {
  const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return Array.from(new Uint8Array(bytes), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('')
}
export function dataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
export async function fileStore(owner, key, blob) {
  const path = owner + '-' + key
  if (native) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    const options = { directory: Directory.Data, path }
    if (blob)
      return Filesystem.writeFile({
        ...options,
        data: (await dataURL(blob)).split(',')[1],
      })
    const result = await Filesystem.readFile(options)
    return (
      await fetch('data:application/octet-stream;base64,' + result.data)
    ).blob()
  }
  const { db } = openStore(owner)
  const cached = await db.blobs.get(key)
  if (cached) {
    if (!blob) return cached.blob
    // Reads prefer IndexedDB, so repairs must replace that copy too.
    return db.blobs.put({ id: key, blob })
  }
  try {
    const root = await navigator.storage.getDirectory()
    const handle = await root.getFileHandle(path, { create: !!blob })
    if (!blob) return await handle.getFile()
    const stream = await handle.createWritable()
    await stream.write(blob)
    await stream.close()
  } catch (error) {
    if (!blob) throw error
    await db.blobs.put({ id: key, blob })
  }
}
