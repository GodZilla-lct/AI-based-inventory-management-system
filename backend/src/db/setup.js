/**
 * Database setup. Safe to re-run.
 *   1. creates every collection, with the database-level validators from validators.js (collMod if it exists)
 *   2. builds every index declared in the Mongoose schemas (syncIndexes also drops indexes no longer declared)
 * Usage: npm run db:setup   (uses MONGO_URI from .env)
 * The seed and the tests call setup() too, so validators are always on.
 */
const mongoose = require('mongoose');
const validators = require('./validators');
const { loadModels } = require('./models');

async function setup({ log = () => {} } = {}) {
  const models = loadModels();
  const db = mongoose.connection.db;
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  for (const Model of Object.values(models)) {
    const name = Model.collection.collectionName;
    const validator = validators[name];
    const opts = validator ? { validator, validationLevel: 'strict', validationAction: 'error' } : {};
    let created = false;
    if (!existing.has(name)) {
      // Mongoose may auto-create the same collection at the same moment; then fall through to collMod.
      try { await db.createCollection(name, opts); created = true; } catch (e) { if (e.code !== 48) throw e; }
    }
    if (!created && validator) await db.command({ collMod: name, ...opts });
    await Model.syncIndexes();
    log(`ok  ${name.padEnd(20)} ${validator ? 'validator' : '         '}  ${(await Model.collection.indexes()).length} indexes`);
  }
  const missing = Object.keys(validators).filter((n) => !Object.values(models).some((m) => m.collection.collectionName === n));
  if (missing.length) throw new Error(`validators for unknown collections: ${missing.join(', ')}`);
}

/** Lists documents already in the database that break a validator (collMod does not re-check old data). */
async function findViolations() {
  const db = mongoose.connection.db;
  const out = {};
  for (const [name, validator] of Object.entries(validators)) {
    const n = await db.collection(name).countDocuments({ $nor: [validator] });
    if (n) out[name] = n;
  }
  return out;
}

if (require.main === module) {
  const env = require('../config/env');
  mongoose.connect(env.mongoUri, { writeConcern: { w: 'majority' }, autoCreate: false, autoIndex: false })
    .then(() => setup({ log: console.log }))
    .then(findViolations)
    .then((v) => { console.log(Object.keys(v).length ? `existing documents that break a rule: ${JSON.stringify(v)}` : 'ok  existing data passes every rule'); })
    .then(() => mongoose.disconnect())
    .catch((e) => { console.error(e); process.exit(1); });
}

module.exports = { setup, findViolations };
