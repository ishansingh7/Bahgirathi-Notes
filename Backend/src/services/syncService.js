const mongoose = require('mongoose')
const { User, entities, Change, Processed, File } = require('../models')
const merge = require('./conflictService')
const { fail } = require('../middleware/errorMiddleware')
async function apply(userId, op, session) {
  const { operationId, entityType, entityId, baseVersion } = op
  const key = { userId, operationId }
  const previous = await Processed.findOne(key).session(session)
  if (previous)
    return {
      operationId,
      change: await Change.findOne({ userId, seq: previous.seq }).session(
        session,
      ),
    }
  const Model = entities[entityType]
  const filter = { userId, [entityType + 'Id']: entityId }
  const current = await Model.findOne(filter).session(session).lean()
  const version = current?.version || 0
  let data = op.payload
  if (version !== baseVersion) {
    const base = await Change.findOne({
      userId,
      entityId,
      entityType,
      version: baseVersion,
    })
      .session(session)
      .lean()
    data = current && merge(base?.data, data, current.data)
    if (!data)
      return {
        operationId,
        conflict: current
          ? { version, data: current.data }
          : { version: 0, data: null },
      }
  }
  // The upload path verifies the bytes and detects the image format. A phone's
  // filename or MIME label may disagree with the actual file.
  const records = new Map()
  if (data.files?.length) {
    const stored = await File.find({
      userId,
      checksum: { $in: data.files.map(file => file.checksum) },
    }).session(session).lean()
    for (const record of stored) records.set(record.checksum, record)
    data = {
      ...data,
      files: data.files.map(file => {
        const record = records.get(file.checksum)
        if (!record)
          fail(422, 'Required image missing.', { operationId, checksum: file.checksum })
        return { ...file, mimeType: record.mime, fileSize: record.size }
      }),
    }
  }
  const user = await User.findByIdAndUpdate(
    userId,
    { $inc: { cursor: 1 } },
    { session, returnDocument: 'after' },
  )
  if (!user) fail(401, 'Account unavailable.')
  const change = {
    userId,
    entityType,
    entityId,
    version: version + 1,
    seq: user.cursor,
    data,
  }
  if (entityType === 'note') {
    const ids = []
    for (const file of data.files || []) {
      const existing = await entities.attachment
        .findOne({ userId, attachmentId: file.attachmentId })
        .session(session)
      if (existing && existing.noteId !== entityId)
        fail(409, 'Attachment belongs to another note.')
      const record = records.get(file.checksum)
      ids.push(file.attachmentId)
      await entities.attachment.updateOne(
        { userId, attachmentId: file.attachmentId },
        {
          $set: {
            ...file,
            noteId: entityId,
            storageReference: String(record.ref),
            thumbnailReference: String(record.thumb),
            uploadStatus: 'verified',
            version: version + 1,
            serverUpdatedAt: new Date(),
            deleted: !!data.deleted,
          },
        },
        { upsert: true, session },
      )
    }
    await entities.attachment.updateMany(
      { userId, noteId: entityId, attachmentId: { $nin: ids } },
      {
        $set: {
          deleted: true,
          serverUpdatedAt: new Date(),
          version: version + 1,
        },
      },
      { session },
    )
  }
  const { files, createdAt, updatedAt, noteId, ...fields } = data
  await Model.updateOne(
    filter,
    {
      $set: {
        ...fields,
        ...filter,
        ...(entityType !== 'note' && noteId ? { noteId } : {}),
        data,
        seq: user.cursor,
        version: change.version,
        serverUpdatedAt: new Date(),
      },
    },
    { upsert: true, session },
  )
  await Change.create([change], { session })
  await Processed.create([{ ...key, seq: user.cursor }], { session })
  return { operationId, change }
}
const waiting = new Map()

// Subscribe before checking MongoDB so a commit during the read cannot be lost.
async function waitForChange(uid, after, res) {
  const key = String(uid)
  const listeners = waiting.get(key) || new Set()
  waiting.set(key, listeners)
  let wake
  const pending = new Promise(resolve => { wake = resolve })
  const notify = seq => { if (seq > after) wake(seq) }
  const close = () => wake(after)
  listeners.add(notify)
  res.once('close', close)
  const timer = setTimeout(close, 18000)
  try {
    const user = await User.findById(uid).select('cursor').lean()
    if (!user) fail(401, 'Account unavailable.')
    if (user.cursor !== after) return user.cursor
    // The next request checks MongoDB again after a timeout or server restart.
    return await pending
  } finally {
    clearTimeout(timer)
    res.off('close', close)
    listeners.delete(notify)
    if (!listeners.size) waiting.delete(key)
  }
}

async function push(uid, op) {
  const result = await mongoose.connection.transaction(session => apply(uid, op, session))
  if (result.change) {
    for (const notify of waiting.get(String(uid)) || []) notify(result.change.seq)
  }
  return result
}
module.exports = { apply, push, waitForChange }
