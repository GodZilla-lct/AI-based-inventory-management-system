const mongoose = require('mongoose');
const env = require('./env');
const logger = require('../utils/logger');

async function connectDb(uri = env.mongoUri) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { writeConcern: { w: 'majority' } });
  logger.info(`MongoDB connected (${mongoose.connection.name})`);
  return mongoose.connection;
}

module.exports = { connectDb };
