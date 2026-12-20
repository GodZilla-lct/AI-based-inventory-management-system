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
  await migrateRoles(log);
  await backfillAuditExpiry(log);
  const missing = Object.keys(validators).filter((n) => !Object.values(models).some((m) => m.collection.collectionName === n));
  if (missing.length) throw new Error(`validators for unknown collections: ${missing.join(', ')}`);
}

/**
 * Roles are data, so a database seeded before a release lacks that release's roles and permissions.
 * Adds any missing default role, and gives existing default roles the permissions added since (never removes any).
 * Skipped on an empty database: the seed and the tests insert the roles themselves.
 */
const ADDED_PERMISSIONS = { admin: ['dispatch:read', 'dispatch:manage'], inventory_manager: ['dispatch:read', 'dispatch:manage'] };
async function migrateRoles(log) {
  const roles = mongoose.connection.db.collection('roles');
  if (!(await roles.estimatedDocumentCount())) return;
  const { DEFAULT_ROLES } = require('../config/permissions');
  for (const r of DEFAULT_ROLES) {
    const res = await roles.updateOne({ key: r.key }, { $setOnInsert: { ...r, isSystem: true, createdAt: new Date(), updatedAt: new Date() } }, { upsert: true });
    if (res.upsertedCount) log(`ok  role ${r.key} added`);
  }
  for (const [key, perms] of Object.entries(ADDED_PERMISSIONS)) await roles.updateOne({ key }, { $addToSet: { permissions: { $each: perms } } });
}

/**
 * Audit rows written before retention existed have no expiresAt, so the TTL index would keep them forever.
 * Gives them one from their own createdAt (raw driver: the model blocks updates on this append-only collection).
 */
async function backfillAuditExpiry(log) {
  const { retention } = require('../config/env');
  const col = mongoose.connection.db.collection('audit_logs');
  const day = 864e5;
  const security = { $regexMatch: { input: { $ifNull: ['$action', ''] }, regex: '^(auth|session)\\.' } };
  const res = await col.updateMany({ expiresAt: { $exists: false } }, [{ $set: {
    expiresAt: { $add: [{ $ifNull: ['$createdAt', '$$NOW'] }, { $cond: [security, retention.auditSecurityDays * day, retention.auditDays * day] }] },
  } }]);
  if (res.modifiedCount) log(`ok  audit_logs: retention date set on ${res.modifiedCount} older rows`);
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
