const router = require('express').Router()
const { z } = require('zod')
const { operation } = require('../middleware/validationMiddleware')
const { User, Change, File } = require('../models')
const { push, waitForChange } = require('../services/syncService')
router.post(['/push', '/resolve-conflict'], async (req, res) => {
  const ops = z.array(operation).min(1).max(25).parse(req.body.operations)
  const results = []
  for (const op of ops) results.push(await push(req.uid, op))
  res.json(results)
})
router.get('/pull', async (req, res) => {
  const cursor = z.coerce
    .number()
    .int()
    .nonnegative()
    .parse(req.query.cursor || 0)
  const changes = await Change.find({ userId: req.uid, seq: { $gt: cursor } })
    .sort({ seq: 1 })
    .limit(25)
    .lean()
  res.json({
    changes,
    cursor: changes.at(-1)?.seq ?? cursor,
    more: changes.length === 25,
  })
})
router.get('/status', async (req, res) => {
  if (req.query.brief === '1' && req.query.after !== undefined) {
    const after = z.coerce.number().int().nonnegative().parse(req.query.after)
    const cursor = await waitForChange(req.uid, after, res)
    if (!res.destroyed) res.json({ cursor })
    return
  }
  const user = await User.findById(req.uid)
  if (req.query.brief === '1') return res.json({ cursor: user.cursor })
  const [usage] = await File.aggregate([
    { $match: { userId: req.uid } },
    { $group: { _id: null, size: { $sum: '$size' } } },
  ])
  res.json({
    cursor: user.cursor,
    bytes: usage?.size || 0,
    days: user.days,
    retain: user.retain,
    username: user.username,
    fullName: user.fullName,
  })
})
module.exports = router
