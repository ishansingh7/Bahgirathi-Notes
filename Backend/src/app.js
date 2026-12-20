const express = require('express')
const app = express()
const { rateLimit } = require('express-rate-limit')
const { fail, error } = require('./middleware/errorMiddleware')
const {
  User,
  Session,
  Device,
  File,
  Change,
  Backup,
  Processed,
  entities,
} = require('./models')
const { id } = require('./middleware/validationMiddleware')
const origins = process.env.APP_ORIGIN.split(',').map((s) => s.trim())
// Only this project's Render service should trust its production website.
if (process.env.RENDER_EXTERNAL_HOSTNAME === 'bhagirathi-api.onrender.com') {
  origins.push('https://bahgirathi-notes-4fc9-chi.vercel.app')
}
app.disable('x-powered-by')
// Trust only the nearest Render proxy, never arbitrary forwarded chains.
if (process.env.RENDER === 'true') app.set('trust proxy', 1)
else if (process.env.TRUST_LOCAL_PROXY === 'true') app.set('trust proxy', 'loopback')
app.use(
  require('helmet')(),
  require('cors')({ origin: origins, credentials: true, maxAge: 600 }),
  require('cookie-parser')(),
)
app.use((req, res, next) => {
  if (req.headers.origin && !origins.includes(req.headers.origin))
    fail(403, 'Invalid origin.')
  res.set('Cache-Control', 'no-store')
  next()
})
app.use((req, res, next) => {
  if (
    req.method === 'POST' &&
    req.path.startsWith('/api/auth/') &&
    !req.is('application/json')
  )
    fail(400, 'JSON required.')
  next()
})
app.use(
  rateLimit({ windowMs: 60000, limit: 300 }),
  express.json({ limit: '6mb' }),
)
app.use(
  '/api/auth',
  rateLimit({ windowMs: 60000, limit: 25 }),
  require('./routes/authRoutes'),
)
app.get('/api/health', (req, res) => {
  const connected = require('mongoose').connection.readyState === 1
  res
    .set('X-Bhagirathi-Service', 'api')
    .set('X-Bhagirathi-Sync', 'long-poll')
    .status(connected ? 200 : 503)
    .json({ status: connected ? 'ready' : 'unavailable' })
})
app.use('/api', require('./middleware/authMiddleware'))
app.use('/api/sync', require('./routes/syncRoutes'))
app.use('/api/backup', require('./routes/backupRoutes'))
app.use('/api/attachments', require('./routes/attachmentRoutes'))
app.get('/api/devices', async (req, res) =>
  res.json(await Device.find({ userId: req.uid })),
)
app.post('/api/devices/register', async (req, res) => {
  await Device.updateOne(
    { userId: req.uid, deviceId: req.session.deviceId },
    { name: require('zod').z.string().max(120).parse(req.body.name) },
    { upsert: true },
  )
  res.sendStatus(204)
})
app.delete('/api/devices/:id', async (req, res) => {
  const key = { userId: req.uid, deviceId: id.parse(req.params.id) }
  await Session.deleteMany(key)
  await Device.deleteOne(key)
  res.sendStatus(204)
})
app.delete('/api/account', async (req, res) => {
  const user = await User.findById(req.uid)
  if (
    typeof req.body.password !== 'string' ||
    !(await require('bcryptjs').compare(req.body.password, user.password))
  )
    fail(403, 'Incorrect password.')
  await require('mongoose').connection.transaction(async (session) => {
    for (const model of [
      Session,
      Device,
      File,
      Change,
      Processed,
      Backup,
      ...Object.values(entities),
    ])
      await model.deleteMany({ userId: req.uid }, { session })
    await User.deleteOne({ _id: req.uid }, { session })
  })
  res.sendStatus(204)
})
app.use(error)
module.exports = app
