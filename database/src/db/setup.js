'use strict';
/**
 * One-time (and safe to re-run) database setup:
 *   1. creates every collection, with the DB-level validators from validators.js
 *   2. builds all indexes declared in the Mongoose schemas (syncIndexes drops indexes not in the schema)
 *   3. creates the number counters
 * Usage: MONGO_URI="mongodb://127.0.0.1:27017/inventory?replicaSet=rs0" node src/db/setup.js
 */
const mongoose = require('mongoose');
const models = require('../models');
const validators = require('./validators');

const COUNTERS = [
  ['sale_shop', 'S', 5, 10000], ['retailer_order', 'RO', 4, 2000], ['receipt', 'R', 5, 0], ['credit_note', 'CN', 5, 0],
  ['payment', 'PAY', 6, 0], ['transfer', 'TR', 5, 0], ['return', 'RET', 5, 0], ['dispatch', 'DSP', 5, 0],
  ['retailer', 'RT', 4, 0], ['purchase_order', 'PO', 5, 0],
];

async function setup({ log = console.log } = {}) {
  const db = mongoose.connection.db;
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  for (const Model of Object.values(models)) {
    const name = Model.collection.collectionName;
    const validator = validators[name];
    const opts = validator ? { validator, validationLevel: 'strict', validationAction: 'error' } : {};
    if (!existing.has(name)) await db.createCollection(name, opts);
    else if (validator) await db.command({ collMod: name, ...opts });
    await Model.syncIndexes();
    log(`ok  ${name.padEnd(18)} ${validator ? 'validator ' : '          '}${(await Model.collection.indexes()).length} indexes`);
  }
  for (const [id, prefix, pad, start] of COUNTERS) {
    await models.Counter.updateOne({ _id: id }, { $setOnInsert: { seq: start, prefix, pad } }, { upsert: true });
  }
  log(`ok  counters (${COUNTERS.length})`);
}

if (require.main === module) {
  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/inventory?replicaSet=rs0';
  mongoose.connect(uri, { writeConcern: { w: 'majority' }, autoCreate: false, autoIndex: false })
    .then(() => setup())
    .then(() => mongoose.disconnect())
    .catch((e) => { console.error(e); process.exit(1); });
}

module.exports = { setup, COUNTERS };
