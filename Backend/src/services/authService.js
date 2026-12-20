const crypto = require('node:crypto')
const jwt = require('jsonwebtoken')
const { Session } = require('../models')
const token = () => crypto.randomBytes(32).toString('hex')
const hash = (x) => crypto.createHash('sha256').update(x).digest('hex')
const cookie = {
  httpOnly: true,
  sameSite: 'strict',
  secure: process.env.NODE_ENV === 'production',
  path: '/api/auth',
}
async function issue(res, session, native, fullName) {
  const raw = token()
  session.hash = hash(raw)
  session.expires = new Date(Date.now() + 30 * 86400000)
  await session.save()
  if (!native)
    res.cookie('refresh', raw, { ...cookie, expires: session.expires })
  res.json({
    fullName,
    access: jwt.sign({ sid: String(session._id) }, process.env.JWT_SECRET, {
      expiresIn: '10m',
    }),
    refresh: native ? raw : undefined,
    userId: String(session.userId),
  })
}
module.exports = { token, hash, cookie, issue }
