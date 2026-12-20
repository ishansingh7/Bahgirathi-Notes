const databaseError = require('../config/databaseError')
let lastDiagnostic, loggedAt
const fail = (status, message, missingImage) => {
  throw Object.assign(new Error(message), { status, public: true, missingImage })
}
function error(err, req, res, next) {
  if (res.headersSent) return next(err)
  if (err.public) return res.status(err.status).json({ error: err.message, missingImage: err.missingImage })
  if (err.name === 'ZodError' || err.status === 400)
    return res.status(400).json({ error: 'Check the submitted fields.' })
  if (err.status === 413)
    return res.status(413).json({ error: 'File or request too large.' })
  if (err.code === 11000)
    return res.status(409).json({ error: 'Record already exists.' })
  const diagnostic = databaseError(err)
  if (diagnostic) {
    if (diagnostic !== lastDiagnostic || Date.now() - loggedAt >= 60000) {
      console.error(diagnostic)
      lastDiagnostic = diagnostic
      loggedAt = Date.now()
    }
    res.set('Retry-After', '30')
    return res.status(503).json({ error: 'Database unavailable. Please try again in 30 seconds.' })
  }
  console.error(err.name, err.code ?? '')
  res.status(503).json({ error: 'Service unavailable. Please retry later.' })
}
module.exports = { fail, error }
