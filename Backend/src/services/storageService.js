const { pipeline } = require('node:stream/promises')
const { Readable } = require('node:stream')
const sharp = require('sharp')
const bucket = require('../config/gridfs')
const { File } = require('../models')
const { hash } = require('./authService')
const { fail } = require('../middleware/errorMiddleware')
async function write(uid, bytes, name) {
  const out = bucket().openUploadStream(name, { metadata: { userId: uid } })
  await pipeline(Readable.from(bytes), out)
  return out.id
}
async function verify(userId, file) {
  const record = await File.findOne({ userId, checksum: file.checksum })
  if (!record) fail(422, 'Backup image missing.')
  const digest = require('node:crypto').createHash('sha256')
  for await (const chunk of bucket().openDownloadStream(record.ref))
    digest.update(chunk)
  if (digest.digest('hex') !== file.checksum)
    fail(422, 'Image integrity check failed.')
}
async function upload(userId, bytes, checksum) {
  if (!Buffer.isBuffer(bytes) || hash(bytes) !== checksum)
    fail(400, 'Invalid image checksum.')
  if (await File.exists({ userId, checksum })) return
  let thumb, mime
  try {
    const image = sharp(bytes, { limitInputPixels: 40000000 })
    mime = 'image/' + (await image.metadata()).format
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw Error()
    thumb = await image
      .rotate()
      .resize(400, 400, { fit: 'inside', withoutEnlargement: true })
      .webp()
      .toBuffer()
  } catch {
    fail(400, 'Use a valid JPEG, PNG or WebP up to 40 megapixels.')
  }
  const ref = await write(userId, bytes, checksum)
  await File.create({
    userId,
    checksum,
    size: bytes.length,
    mime,
    ref,
    thumb: await write(userId, thumb, checksum + '.webp'),
  })
}
async function cleanup() {
  const db = require('mongoose').connection.db
  const cutoff = new Date(Date.now() - 86400000)
  const { Change } = require('../models')
  for await (const file of File.find({ createdAt: { $lt: cutoff } })) {
    if (
      !(await Change.exists({
        userId: file.userId,
        'data.files.checksum': file.checksum,
      }))
    )
      await file.deleteOne()
  }
  for await (const f of db
    .collection('fs.files')
    .find({ uploadDate: { $lt: cutoff } })) {
    if (!(await File.exists({ $or: [{ ref: f._id }, { thumb: f._id }] })))
      await bucket().delete(f._id)
  }
}
module.exports = { upload, verify, cleanup }
