'use strict';
const mongoose = require('mongoose');

/**
 * Runs `fn(session)` in one MongoDB transaction with snapshot reads and majority writes.
 * session.withTransaction() retries the whole function on TransientTransactionError
 * (e.g. a write conflict when two people sell the last unit at the same moment),
 * so `fn` must have no side effects outside the database. Business errors (AppError) abort without retry.
 * Side effects that must happen only once (push notifications) go in the returned `after` list.
 */
async function withTxn(fn) {
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      result = await fn(session);
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
  } finally {
    await session.endSession();
  }
  return result;
}

module.exports = { withTxn };
