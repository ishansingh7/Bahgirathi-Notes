const mongoose = require('mongoose')
const { Schema } = mongoose
const userId = { type: Schema.Types.ObjectId, required: true, index: true }
function model(name, fields, unique) {
  const schema = new Schema(fields, { timestamps: true, minimize: false })
  if (unique) schema.index({ userId: 1, [unique]: 1 }, { unique: true })
  return mongoose.model(name, schema, name)
}
const User = model('users', {
  fullName: String,
  username: { type: String, unique: true, sparse: true },
  answerHash: { type: String, select: false },
  // Only pre-username accounts have an email address.
  email: String,
  password: String,
  verified: Boolean,
  cursor: { type: Number, default: 0 },
  days: { type: Number, default: 1 },
  retain: { type: Number, default: 10 },
  nextBackup: { type: Date, default: () => new Date(Date.now() + 86400000) },
})
const Device = model(
  'devices',
  { userId, deviceId: String, name: String },
  'deviceId',
)
const Session = model('refreshTokens', {
  userId,
  deviceId: String,
  hash: String,
  expires: { type: Date, expires: 0 },
})
const entities = {}
for (const type of [
  'note',
  'attachment',
  'label',
  'folder',
  'checklist',
  'setting',
]) {
  const key = type + 'Id'
  entities[type] = model(
    type + 's',
    {
      userId,
      [key]: String,
      noteId: String,
      title: String,
      content: String,
      contentType: String,
      color: String,
      textColor: String,
      fontSize: Number,
      pinned: Boolean,
      favorite: Boolean,
      archived: { type: Boolean, index: true },
      deleted: { type: Boolean, index: true },
      folderId: String,
      labels: [String],
      reminderAt: Date,
      deletedAt: Date,
      version: { type: Number, index: true },
      serverUpdatedAt: { type: Date, index: true },
      checksum: String,
      fileName: String,
      fileSize: Number,
      mimeType: String,
      storageReference: String,
      thumbnailReference: String,
      uploadStatus: String,
      data: Schema.Types.Mixed,
      seq: Number,
    },
    key,
  )
}
const Change = model(
  'changeLogs',
  {
    userId,
    seq: Number,
    entityType: String,
    entityId: String,
    version: Number,
    data: Schema.Types.Mixed,
  },
  'seq',
)
Change.schema.index({ userId: 1, entityType: 1, entityId: 1, version: 1 })
const Processed = model(
  'processedOperations',
  { userId, operationId: String, seq: Number },
  'operationId',
)
const Backup = model('backupSnapshots', {
  userId,
  manifest: [Number],
  digest: String,
})
const File = model(
  'files',
  {
    userId,
    checksum: String,
    size: Number,
    mime: String,
    ref: Schema.Types.ObjectId,
    thumb: Schema.Types.ObjectId,
  },
  'checksum',
)
module.exports = {
  User,
  Device,
  Session,
  entities,
  Change,
  Processed,
  Backup,
  File,
}
