const path = require('node:path')
const { mkdir } = require('node:fs/promises')
const { setTimeout: delay } = require('node:timers/promises')
const { MongoMemoryReplSet } = require('mongodb-memory-server')

async function checkPort() {
  const probe = require('node:net').createServer()
  await new Promise((resolve, reject) => {
    probe.once('error', reject)
    probe.listen(27147, '127.0.0.1', () => probe.close(resolve))
  })
}

// A persisted replica set records its member address, so keep the same port on restart.
module.exports = async function localReplica() {
  // On Windows, the previous mongod can outlive a watch restart by a few seconds.
  for (let attempt = 0; ; attempt++) {
    try {
      await checkPort()
      break
    } catch (err) {
      if (err.code !== 'EADDRINUSE' || attempt >= 10) throw err
      await delay(500)
    }
  }
  const dbPath = path.resolve(__dirname, '../../.data/mongo')
  await mkdir(dbPath, { recursive: true })
  const replica = await MongoMemoryReplSet.create({
    instanceOpts: [{ dbPath, port: 27147 }],
    replSet: {
      // Ctrl+C is broadcast to the Windows console. Let Node stop mongod
      // through the replica manager after the API has drained its requests.
      spawn:
        process.platform === 'win32'
          ? { detached: true, windowsHide: true }
          : {},
      name: 'bhagirathiDev',
      ip: '127.0.0.1',
      count: 1,
      storageEngine: 'wiredTiger',
    },
  })
  return replica
}
