const router = require('express').Router()
const { z } = require('zod')
const bcrypt = require('bcryptjs')
const { User, Session, Device } = require('../models')

const { token, hash, cookie, issue } = require('../services/authService')
const { fail } = require('../middleware/errorMiddleware')
const auth = require('../middleware/authMiddleware')
const { rateLimit } = require('express-rate-limit')
const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,32}$/)
const password = z
  .string()
  .min(6)
  .refine((p) => Buffer.byteLength(p) <= 72)
const answer = z
  .string()
  .max(256)
  .transform((a) =>
    a.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase(),
  )
  .pipe(
    z
      .string()
      .min(3)
      .refine((a) => Buffer.byteLength(a) <= 72),
  )
const code = z.string().length(64)
const recovery = z.object({ username, password, answer })
const registration = recovery.extend({
  fullName: z.string().trim().min(1).max(100),
})
const recoveryPolicy = {
  windowMs: 15 * 60000,
  limit: 5,
  message: { error: 'Too many recovery attempts. Try again in 15 minutes.' },
  skipSuccessfulRequests: true,
}
const recoveryLimit = rateLimit(recoveryPolicy)
const accountLimit = rateLimit({
  ...recoveryPolicy,
  keyGenerator(req) {
    const id = username.safeParse(req.body?.username)
    return id.success ? 'account:' + id.data : 'invalid'
  },
})
router.post('/register', async (req, res) => {
  const input = registration.parse(req.body)
  const [digest, answerHash] = await Promise.all([
    bcrypt.hash(input.password, 12),
    bcrypt.hash(input.answer, 12),
  ])
  try {
    await User.create({
      fullName: input.fullName,
      username: input.username,
      password: digest,
      answerHash,
    })
  } catch (err) {
    if (err.code === 11000) fail(409, 'Username is already taken.')
    throw err
  }
  res.sendStatus(204)
})
// Only verified legacy accounts can convert, and only with their existing password.
router.post('/upgrade', async (req, res) => {
  const input = registration
    .extend({ legacyId: z.string().trim().email().toLowerCase() })
    .parse(req.body)
  const user = await User.findOne({
    email: input.legacyId,
    verified: true,
    username: { $exists: false },
  })
  if (!user || !(await bcrypt.compare(input.password, user.password)))
    fail(401, 'Check your previous account details.')
  const changed = await User.updateOne(
    { _id: user._id, username: { $exists: false }, password: user.password },
    {
      $set: {
        fullName: input.fullName,
        username: input.username,
        answerHash: await bcrypt.hash(input.answer, 12),
      },
    },
  )
  if (!changed.modifiedCount) fail(409, 'Account already upgraded.')
  res.sendStatus(204)
})
const dummyHash = bcrypt.hashSync(token(), 12)
router.post(
  '/reset-password',
  recoveryLimit,
  accountLimit,
  async (req, res) => {
    const input = recovery.parse(req.body)
    const user = await User.findOne({ username: input.username }).select(
      '+answerHash',
    )
    const valid = await bcrypt.compare(
      input.answer,
      user?.answerHash || dummyHash,
    )
    if (!user?.answerHash || !valid)
      fail(400, 'Incorrect username or recovery answer.')
    const digest = await bcrypt.hash(input.password, 12)
    await User.db.transaction(async (session) => {
      const result = await User.updateOne(
        { _id: user._id, password: user.password },
        { $set: { password: digest } },
        { session },
      )
      if (!result.modifiedCount) fail(409, 'Account changed. Try again.')
      await Session.deleteMany({ userId: user._id }, { session })
    })
    res.sendStatus(204)
  },
)
router.post('/login', async (req, res) => {
  const input = z
    .object({
      username,
      password,
      deviceId: z.string().uuid(),
      name: z.string().max(120),
      native: z.boolean().optional(),
    })
    .parse(req.body)
  const user = await User.findOne({ username: input.username })
  const valid = await bcrypt.compare(
    input.password,
    user?.password || dummyHash,
  )
  if (!user || !valid) fail(401, 'Incorrect username or password.')
  const key = { userId: user._id, deviceId: input.deviceId }
  await Device.updateOne(key, { name: input.name }, { upsert: true })
  await issue(res, new Session(key), input.native, user.fullName)
})
router.post('/refresh', async (req, res) => {
  const raw = code.safeParse(req.body?.refresh ?? req.cookies.refresh)
  if (!raw.success) fail(401, 'Sign in again.')
  const session = await Session.findOneAndUpdate(
    { hash: hash(raw.data), expires: { $gt: new Date() } },
    { hash: hash(token()) },
    { returnDocument: 'after' },
  )
  if (!session) fail(401, 'Sign in again.')
  await issue(res, session, Boolean(req.body?.refresh))
})
router.post('/logout', async (req, res) => {
  const raw = req.body?.refresh ?? req.cookies.refresh
  if (typeof raw === 'string') await Session.deleteOne({ hash: hash(raw) })
  res.clearCookie('refresh', cookie).sendStatus(204)
})
router.get('/me', auth, async (req, res) =>
  res.json(await User.findById(req.uid).select('username fullName days retain cursor')),
)
module.exports = router
