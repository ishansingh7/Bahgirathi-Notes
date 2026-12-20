const express = require('express')
const router = express.Router()
const { File, Change } = require('../models')
const { upload } = require('../services/storageService')
const bucket = require('../config/gridfs')
const { fail } = require('../middleware/errorMiddleware')
router.post(
  '/upload',
  express.raw({ type: 'application/octet-stream', limit: '12mb' }),
  async (req, res) => {
    await upload(req.uid, req.body, req.headers['x-checksum'])
    res.sendStatus(204)
  },
)
async function lookup(req) {
  const file = await File.findOne({ userId: req.uid, checksum: req.params.id })
  if (!file) fail(404, 'Image unavailable.')
  return file
}
router.get(['/:id', '/:id/thumbnail'], async (req, res, next) => {
  const file = await lookup(req)
  if (req.method === 'HEAD') return res.sendStatus(200)
  const small = req.path.endsWith('/thumbnail')
  res.type(small ? 'image/webp' : file.mime)
  bucket()
    .openDownloadStream(small ? file.thumb : file.ref)
    .on('error', next)
    .pipe(res)
})
router.delete('/:id', async (req, res) => {
  const file = await lookup(req)
  if (
    await Change.exists({
      userId: req.uid,
      'data.files.checksum': file.checksum,
    })
  )
    fail(409, 'Image is retained by version history.')
  await file.deleteOne()
  res.sendStatus(204)
})
module.exports = router
