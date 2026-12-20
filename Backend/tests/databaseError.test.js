const { test } = require('node:test')
const assert = require('node:assert/strict')
const databaseError = require('../src/config/databaseError')
const { error } = require('../src/middleware/errorMiddleware')

test('an Atlas outage logs one safe diagnostic for repeated requests', (t) => {
  process.env.MONGODB_URI = 'mongodb+srv://example.mongodb.net/notes'
  const log = t.mock.method(console, 'error', () => {})
  const err = { name: 'MongoServerSelectionError', message: 'private details' }
  const res = {
    set(key, value) { assert.deepEqual([key, value], ['Retry-After', '30']) },
    status(status) { assert.equal(status, 503); return this },
    json(body) { assert.match(body.error, /Database unavailable/) },
  }
  for (let i = 0; i < 10; i++) error(err, {}, res)
  assert.equal(log.mock.callCount(), 1)
  const message = log.mock.calls[0].arguments[0]
  assert.match(message, /27017/)
  assert.doesNotMatch(message, /private|undefined/)
  const nested = { cause: { code: 'ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR' } }
  err.reason = { servers: new Map([['server', { error: nested }]]) }
  assert.match(databaseError(err), /TLS/)
  assert.match(databaseError({ code: 18 }), /authentication/)
  assert.match(databaseError({ code: 'ENOTFOUND' }), /DNS/)
})
