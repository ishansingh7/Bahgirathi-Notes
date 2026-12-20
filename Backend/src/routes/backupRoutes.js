const router = require('express').Router()
const { Backup, User } = require('../models')
const { z } = require('zod')
const { create, load, restore } = require('../services/backupService')
const id = z.string().regex(/^[a-f0-9]{24}$/)
router.post('/create', async (req, res) => res.json(await create(req.uid)))
router.get('/list', async (req, res) =>
  res.json(
    await Backup.find({ userId: req.uid })
      .sort({ _id: -1 })
      .limit(100)
      .select('createdAt'),
  ),
)
router.get('/latest', async (req, res) =>
  res.json(await Backup.findOne({ userId: req.uid }).sort({ _id: -1 })),
)
router.post('/schedule', async (req, res) => {
  const { days, retain } = z
    .object({
      days: z.number().int().min(0).max(365),
      retain: z.number().int().min(1).max(100),
    })
    .parse(req.body)
  await User.updateOne(
    { _id: req.uid },
    { days, retain, nextBackup: new Date(Date.now() + days * 86400000) },
  )
  res.sendStatus(204)
})
router.post('/restore', async (req, res) =>
  res.json({
    count: await restore(
      req.uid,
      id.parse(req.body.backupId),
      z.string().uuid().optional().parse(req.body.noteId),
    ),
  }),
)
router.get('/:id', async (req, res) =>
  res.json(await load(req.uid, id.parse(req.params.id))),
)
router.delete('/', async (req, res) => {
  await User.updateOne({ _id: req.uid }, { days: 0 })
  await Backup.deleteMany({ userId: req.uid })
  res.sendStatus(204)
})
router.delete('/:id', async (req, res) => {
  await Backup.deleteOne({ _id: id.parse(req.params.id), userId: req.uid })
  res.sendStatus(204)
})
module.exports = router
