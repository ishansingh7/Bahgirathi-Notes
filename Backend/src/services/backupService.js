const { randomUUID } = require('node:crypto')
const { Backup, User, Change } = require('../models')
const { verify } = require('./storageService')
const { hash } = require('./authService')
const { push } = require('./syncService')
const { fail } = require('../middleware/errorMiddleware')
async function inspect(uid, manifest) {
  const rows = await Change.find({ userId: uid, seq: { $in: manifest } })
    .sort({ seq: 1 })
    .lean()
  if (rows.length !== manifest.length) fail(422, 'Missing backup versions.')
  const seen = new Set()
  for (const row of rows)
    for (const file of row.data.files || []) {
      if (!seen.has(file.checksum)) await verify(uid, file)
      seen.add(file.checksum)
    }
  return {
    rows,
    digest: hash(
      JSON.stringify(
        rows.map((r) => [r.seq, r.entityId, r.entityType, r.version, r.data]),
      ),
    ),
  }
}
async function create(uid) {
  const user = await User.findById(uid)
  const latest = await Change.aggregate([
    { $match: { userId: uid, seq: { $lte: user.cursor } } },
    { $group: { _id: ['$entityType', '$entityId'], seq: { $max: '$seq' } } },
  ])
  const manifest = latest.map((r) => r.seq)
  const { digest } = await inspect(uid, manifest)
  const backup = await Backup.create({ userId: uid, manifest, digest })
  const old = await Backup.find({ userId: uid })
    .sort({ _id: -1 })
    .skip(user.retain)
    .select('_id')
  await Backup.deleteMany({ userId: uid, _id: { $in: old.map((b) => b._id) } })
  await User.updateOne(
    { _id: uid },
    { nextBackup: new Date(Date.now() + user.days * 86400000) },
  )
  return backup
}
async function load(uid, id) {
  const snapshot = await Backup.findOne({ userId: uid, _id: id })
  if (!snapshot) fail(404, 'Backup unavailable.')
  const { rows, digest } = await inspect(uid, snapshot.manifest)
  if (snapshot.digest !== digest) fail(422, 'Backup integrity check failed.')
  return rows
}
async function restore(uid, id, noteId) {
  const rows = await load(uid, id)
  let count = 0
  for (const row of rows) {
    if (
      row.entityType === 'setting' ||
      row.data.purged ||
      (noteId && row.entityId !== noteId)
    )
      continue
    const data = {
      ...row.data,
      deleted: false,
      deletedAt: null,
      updatedAt: new Date().toISOString(),
    }
    if (data.files)
      data.files = data.files.map((file) => ({
        ...file,
        attachmentId: randomUUID(),
      }))
    if (row.entityType === 'note')
      data.title = ('Recovered · ' + data.title).slice(0, 300)
    await push(uid, {
      operationId: randomUUID(),
      entityType: row.entityType,
      entityId: randomUUID(),
      payload: data,
      baseVersion: 0,
    })
    count++
  }
  return count
}
async function scheduled() {
  for await (const user of User.find({
    days: { $gt: 0 },
    nextBackup: { $lte: new Date() },
  })) {
    try {
      await create(user._id)
    } catch (e) {
      console.error('Snapshot failed', e.name)
    }
  }
}
module.exports = { create, load, restore, scheduled }
