const mongoose = require('mongoose');

// Runs fn inside one MongoDB transaction (majority write concern).
// withTransaction retries the whole callback on transient write conflicts.
async function runInTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await fn(session); }, {
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority' },
    });
    return result;
  } finally {
    await session.endSession();
  }
}
module.exports = { runInTransaction };
