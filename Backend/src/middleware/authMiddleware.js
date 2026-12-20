const jwt = require('jsonwebtoken')
const { Session } = require('../models')
const { fail } = require('./errorMiddleware')
module.exports = async (req, res, next) => {
  let decoded
  try {
    decoded = jwt.verify(
      req.headers.authorization?.split(' ')[1],
      process.env.JWT_SECRET,
      { algorithms: ['HS256'] },
    )
  } catch {
    fail(401, 'Sign in again.')
  }
  const session = await Session.findOne({
    _id: decoded.sid,
    expires: { $gt: new Date() },
  })
  if (!session) fail(401, 'Session expired.')
  req.uid = session.userId
  req.session = session
  next()
}
