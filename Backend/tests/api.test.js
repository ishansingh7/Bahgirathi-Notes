const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { MongoMemoryReplSet } = require('mongodb-memory-server')
const mongoose = require('mongoose')
const request = require('supertest')
process.env.NODE_ENV = 'test'
process.env.APP_ORIGIN = 'http://localhost:5173,https://localhost'
process.env.JWT_SECRET = randomUUID()
const app = require('../src/app')
const { User } = require('../src/models')
const { hash } = require('../src/services/authService')
test('authenticated offline replay, conflicts, snapshots and isolation', async (t) => {
  const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
  t.after(async () => {
    await mongoose.disconnect()
    await db.stop()
  })
  process.env.MONGODB_URI = db.getUri()
  const oldClient = await mongoose.mongo.MongoClient.connect(
    process.env.MONGODB_URI,
  )
  const users = oldClient.db().collection('users')
  await users.createIndex({ email: 1 }, { unique: true })
  const legacy = await users.insertOne({
    email: 'legacy@example.com',
    verified: true,
    password: await require('bcryptjs').hash('old password', 12),
  })
  await oldClient.close()
  await require('../src/config/database')()
  const api = request.agent(app)
  await api.get('/api/health').expect(200, { status: 'ready' })
  await api.get('/api/sync/pull').expect(401)
  const deviceId = randomUUID()
  await api
    .post('/api/auth/upgrade')
    .send({
      legacyId: 'legacy@example.com',
      username: 'original',
      fullName: 'Original User',
      password: 'old password',
      answer: 'private answer',
    })
    .expect(204)
  assert.equal(
    String((await User.findOne({ username: 'original' }))._id),
    String(legacy.insertedId),
  )
  async function login(username) {
    const input = {
      username,
      fullName: '  Test User  ',
      answer: 'Private answer',
      password: 'long test password',
      deviceId,
      name: 'test',
    }
    await api.post('/api/auth/register').send({...input, password: '12345'}).expect(400)
    await api.post('/api/auth/register').send({...input, fullName: ' '}).expect(400)
    await api.post('/api/auth/register').send(input).expect(204)
    const record = await User.findOne({ username }).select('+answerHash')
    assert.notEqual(record.answerHash, input.answer)
    assert.equal(record.fullName, 'Test User')
    assert.equal(record.email, undefined)
    return (await api.post('/api/auth/login').send(input).expect(200)).body
      .access
  }
  let access = await login('first_user')
  const call = (method, path) =>
    api[method]('/api/' + path).set('Authorization', 'Bearer ' + access)
  const date = new Date().toISOString()
  const op = {
    operationId: randomUUID(),
    entityId: randomUUID(),
    entityType: 'note',
    operationType: 'CREATE',
    deviceId,
    baseVersion: 0,
    payload: {
      title: 'A',
      content: 'original',
      createdAt: date,
      updatedAt: date,
    },
  }
  const send = async () =>
    (
      await call('post', 'sync/push')
        .send({ operations: [op] })
        .expect(200)
    ).body[0]
  const start = performance.now()
  assert.equal((await send()).change.version, 1)
  console.log('Push ms', performance.now() - start)
  assert.equal((await send()).change.version, 1)
  const img = await require('sharp')({
    create: { width: 5, height: 5, channels: 3, background: 'red' },
  })
    .png()
    .toBuffer()
  const checksum = hash(img)
  const upload = (key) =>
    call('post', 'attachments/upload')
      .set('x-checksum', key)
      .type('application/octet-stream')
      .send(img)
  await upload('bad').expect(400)
  await upload(checksum).expect(204)
  op.payload.files = [
    {
      attachmentId: randomUUID(),
      checksum,
      fileSize: img.length,
      fileName: 'test.png',
      mimeType: 'image/png',
    },
  ]
  op.operationId = randomUUID()
  op.baseVersion = 1
  op.payload.content = 'new'
  // Simulate a phone reporting JPEG for a PNG, with stale size metadata.
  const mislabeled = structuredClone(op)
  mislabeled.payload.files[0].mimeType = 'image/jpeg'
  mislabeled.payload.files[0].fileSize++
  const fixed = await call('post', 'sync/push')
    .send({ operations: [mislabeled] }).expect(200)
  assert.deepEqual(fixed.body[0].change.data.files, op.payload.files)
  assert.equal((await send()).change.version, 2)
  const snapshot = (await call('post', 'backup/create').expect(200)).body
  await t.test('Android can sign in, refresh and read the web account backup', async () => {
    const mobile = (method, path) =>
      request(app)[method]('/api/' + path).set('Origin', 'https://localhost')
    const signedIn = await mobile('post', 'auth/login')
      .send({
        username: 'first_user',
        password: 'long test password',
        deviceId: randomUUID(),
        name: 'Android',
        native: true,
      })
      .expect(200)
    assert.equal(signedIn.headers['set-cookie'], undefined)
    assert.ok(signedIn.body.refresh)
    const { body } = await mobile('post', 'auth/refresh')
      .send({ refresh: signedIn.body.refresh })
      .expect(200)
    assert.equal(body.userId, signedIn.body.userId)
    assert.notEqual(body.refresh, signedIn.body.refresh)
    const fromPhone = await mobile('get', 'backup/' + snapshot._id)
      .set('Authorization', 'Bearer ' + body.access)
      .expect(200)
    const fromWeb = await call('get', 'backup/' + snapshot._id).expect(200)
    assert.deepEqual(fromPhone.body, fromWeb.body)
    await mobile('post', 'auth/logout').send({ refresh: body.refresh }).expect(204)
  })
  op.operationId = randomUUID()
  op.payload.content = 'other'
  assert.equal((await send()).conflict.data.content, 'new')
  op.baseVersion = 2
  op.payload.deleted = true
  assert.equal((await send()).change.version, 3)
  await call('post', 'backup/restore')
    .send({ backupId: snapshot._id })
    .expect(200)
  const rows = (await call('get', 'sync/pull?cursor=3')).body.changes
  assert.equal(rows.length, 1)
  assert.equal(rows[0].data.content, 'new')
  assert.notEqual(rows[0].entityId, op.entityId)
  access = (await api.post('/api/auth/refresh').send({}).expect(200)).body
    .access
  await call('delete', 'devices/' + deviceId).expect(204)
  await call('get', 'sync/status').expect(401)
  access = await login('second_user')
  const missing = { ...op, operationId: randomUUID(), baseVersion: 0 }
  await call('post', 'sync/push').send({ operations: [missing] }).expect(422, {
    error: 'Required image missing.',
    missingImage: { operationId: missing.operationId, checksum },
  })
  assert.equal((await call('get', 'sync/pull')).body.changes.length, 0)
  await call('get', 'attachments/' + checksum).expect(404)
  await call('get', 'backup/' + snapshot._id).expect(404)
  const expired = require('jsonwebtoken').sign(
    { sid: 'expired' },
    process.env.JWT_SECRET,
    { expiresIn: -5 },
  )
  await api
    .get('/api/sync/pull')
    .set('Authorization', 'Bearer ' + expired)
    .expect(401)
  await api
    .post('/api/auth/register')
    .send({
      username: 'FIRST_USER',
      fullName: 'Duplicate User',
      password: 'different password',
      answer: 'someone',
    })
    .expect(409)
  const password = 'new123'
  const reset = { username: 'SECOND_user', password }
  await api
    .post('/api/auth/reset-password')
    .send({ ...reset, answer: 'incorrect' })
    .expect(400)
  await call('get', 'sync/status').expect(200)
  await api
    .post('/api/auth/reset-password')
    .send({ ...reset, answer: ' Private   ANSWER ' })
    .expect(204)
  await api
    .post('/api/auth/login')
    .send({
      username: 'second_user',
      password: 'long test password',
      deviceId,
      name: 'test',
    })
    .expect(401)
  await call('get', 'sync/status').expect(401)
  access = (
    await api
      .post('/api/auth/login')
      .send({
        username: 'second_user',
        password,
        name: 'browser',
        deviceId,
      })
      .expect(200)
  ).body.access
  for (let i = 0; i < 4; i++) {
    await api
      .post('/api/auth/reset-password')
      .send({ ...reset, answer: 'incorrect' })
      .expect(400)
  }
  await api
    .post('/api/auth/reset-password')
    .send({ ...reset, answer: 'incorrect' })
    .expect(429)
  await call('delete', 'account').send({ password }).expect(204)
  await call('get', 'sync/status').expect(401)
})
