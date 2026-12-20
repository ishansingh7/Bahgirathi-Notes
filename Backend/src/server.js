const path = require('node:path')
const mongoose = require('mongoose')
const { once } = require('node:events')
require('dotenv').config({
  path: path.resolve(__dirname, '../.env'),
  quiet: true,
})

let server,
  replica,
  timer,
  closing = false

async function close() {
  if (closing) return
  closing = true
  clearTimeout(timer)
  if (server?.listening) await new Promise((resolve) => server.close(resolve))
  try {
    await mongoose.disconnect()
  } finally {
    if (replica) await replica.stop({ doCleanup: false, force: false })
  }
}

function shutdown() {
  if (closing) return
  close().then(
    () => console.log('Bhagirathi API stopped.'),
    (err) => {
      console.error('Shutdown failed:', err.name)
      process.exitCode = 1
    },
  )
}

async function maintain() {
  try {
    await require('./services/backupService').scheduled()
    await require('./services/storageService').cleanup()
  } catch (err) {
    console.error('Scheduled maintenance failed:', err.name)
  } finally {
    if (!closing) timer = setTimeout(maintain, 3600000).unref()
  }
}

async function start() {
  const env = process.env
  const port = Number(env.PORT || 4000)
  const local = env.LOCAL_REPLICA === 'true'
  const host = env.RENDER === 'true' && !local ? '0.0.0.0' : '127.0.0.1'
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    return 'PORT must be between 1 and 65535.'
  if (!env.APP_ORIGIN || !env.JWT_SECRET || env.JWT_SECRET.length < 32)
    return 'Set APP_ORIGIN and a JWT_SECRET of at least 32 characters in Backend/.env. For a new local setup run npm run setup:local.'
  const origins = env.APP_ORIGIN.split(',').map((s) => s.trim())
  if (env.RENDER === 'true' && (local || env.NODE_ENV !== 'production'))
    return 'Render requires NODE_ENV=production and LOCAL_REPLICA=false.'
  if (
    env.NODE_ENV === 'production' &&
    !origins.every(
      (origin) =>
        URL.canParse(origin) &&
        origin.startsWith('https://') &&
        new URL(origin).origin === origin,
    )
  )
    return 'APP_ORIGIN must contain exact HTTPS origins without paths or trailing slashes.'
  if (local) {
    if (env.NODE_ENV !== 'development' || env.MONGODB_URI)
      return 'LOCAL_REPLICA requires development mode and an empty MONGODB_URI. For Atlas, set LOCAL_REPLICA=false.'
    const url = 'http://127.0.0.1:' + port + '/api/health'
    const existing = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(1500),
    }).catch(() => null)
    if (existing) {
      await existing.body?.cancel()
      if (existing.headers.get('X-Bhagirathi-Service') !== 'api')
        return (
          'Another application is using API port ' +
          port +
          '. Change PORT in Backend/.env.'
        )
      if (!existing.ok)
        return 'Bhagirathi is running but its database is unavailable. Check the original terminal.'
      console.log('Bhagirathi API is already running at ' + url)
      console.log(
        'Use the existing server or press Ctrl+C in its terminal before restarting.',
      )
      return
    }
    console.log('Starting local development MongoDB in Backend/.data/mongo ...')
    replica = await require('./config/localReplica')()
    replica.servers[0].instanceInfo.instance.once('instanceClosed', () => {
      if (closing) return
      console.error(
        'Local MongoDB stopped unexpectedly. Restart the backend with npm run dev.',
      )
      process.exitCode = 1
      shutdown()
    })
    env.MONGODB_URI = replica.getUri('bhagirathi')
  } else if (!env.MONGODB_URI)
    return 'Set MONGODB_URI in Backend/.env to a replica set or Atlas database.'

  const app = require('./app')
  await require('./config/database')()
  const hello = await mongoose.connection.db.admin().command({ hello: 1 })
  if (!hello.setName && hello.msg !== 'isdbgrid')
    return 'Sync needs MongoDB transactions. Configure a replica set or Atlas instead of standalone MongoDB.'
  server = app.listen(port, host)
  await once(server, 'listening')
  console.log(
    'Bhagirathi API ready at http://' + host + ':' + port + '/api/health',
  )
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, shutdown)
  void maintain()
}

start()
  .catch((err) => {
    if (err.code === 'EADDRINUSE')
      return err.port === 27147
        ? 'Local MongoDB port 27147 is busy. Stop the previous development server before starting another.'
        : 'Port ' +
            (process.env.PORT || 4000) +
            ' is in use. Stop the other server or change PORT.'
    if (err.name.includes('Mongo') && process.env.MONGODB_URI?.includes('.mongodb.net')) {
      const servers = err.reason?.servers
      const errors = [err, ...(servers instanceof Map
        ? Array.from(servers.values(), (server) => server.error)
        : [])]
      const codes = errors.flatMap((error) => [error?.code, error?.cause?.code])
      if (codes.includes('ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR'))
        return 'MongoDB Atlas TLS handshake failed before authentication. Check the project IP access list for this machine’s public IP, cluster status and network TLS filtering.'
      if (codes.includes(18) || (err.code === 8000 && /auth/i.test(err.message)))
        return 'MongoDB Atlas authentication failed. Check the database user and URL-encoded password in MONGODB_URI.'
    }
    if (err.name.includes('Mongo'))
      return 'MongoDB connection failed. Check database availability, credentials and replica set configuration.'
    return (
      'Could not start the API (' +
      (err.code || err.name) +
      '). Check Backend/.env and installed dependencies.'
    )
  })
  .then(async (message) => {
    if (!message) return
    console.error(message)
    process.exitCode = 1
    await close()
  })
