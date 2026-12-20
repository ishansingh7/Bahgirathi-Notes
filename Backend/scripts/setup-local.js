const { randomBytes } = require('node:crypto')
const { writeFileSync } = require('node:fs')
const path = require('node:path')
const config = [
  'NODE_ENV=development',
  'LOCAL_REPLICA=true',
  'PORT=4000',
  'APP_ORIGIN=http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173',
  'JWT_SECRET=' + randomBytes(48).toString('base64url'),
  '',
]
try {
  writeFileSync(path.join(__dirname, '../.env'), config.join('\n'), {
    flag: 'wx',
    mode: 0o600,
  })
  console.log('Created Backend/.env for local development. Run npm run dev.')
} catch (err) {
  if (err.code !== 'EEXIST') throw err
  console.log('Keeping the existing Backend/.env unchanged.')
}
