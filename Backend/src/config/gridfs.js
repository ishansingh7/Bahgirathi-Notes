const mongoose = require('mongoose')
module.exports = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db)
