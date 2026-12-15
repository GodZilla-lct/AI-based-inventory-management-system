const env = require('./config/env');
const { connectDb } = require('./config/db');
const { createApp } = require('./app');
const logger = require('./utils/logger');
const { startJobs } = require('./jobs');

(async () => {
  try {
    await connectDb();
    const app = createApp();
    app.listen(env.port, '0.0.0.0', () => logger.info(`StockSense API listening on http://localhost:${env.port}/api/v1`));
    startJobs();
  } catch (err) {
    logger.error('Failed to start', { err: err.message });
    process.exit(1);
  }
})();
