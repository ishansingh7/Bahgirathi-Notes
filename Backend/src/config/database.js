const mongoose = require('mongoose')
module.exports = async () => {
  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
  })
  // The original unique email index permits only one missing email.
  // Preserve uniqueness for legacy records before replacing that index.
  const users = mongoose.connection.db.collection('users')
  if (
    await mongoose.connection.db.listCollections({ name: 'users' }).hasNext()
  ) {
    const old = (await users.indexes()).find(
      (index) =>
        index.name === 'email_1' &&
        index.unique &&
        index.key.email === 1 &&
        !index.sparse,
    )
    if (old) {
      await users.createIndex(
        { email: 1 },
        { name: 'legacy_email_unique', unique: true, sparse: true },
      )
      await users.dropIndex(old.name)
    }
  }
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()))
}
