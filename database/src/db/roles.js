'use strict';
/**
 * Least-privilege MongoDB users (run once in mongosh as an admin, with auth enabled).
 * The app user can insert and read audit_logs, stock_movements and receipts but cannot update
 * or delete them, so "append-only" holds even if application code has a bug.
 *
 *   mongosh "mongodb://admin@host/admin" --file src/db/roles.mongosh.js
 */
const DB = 'inventory';
const APPEND_ONLY = ['audit_logs', 'stock_movements', 'receipts'];

const script = `
const dbName = '${DB}';
const appendOnly = ${JSON.stringify(APPEND_ONLY)};
const target = db.getSiblingDB(dbName);
const names = target.getCollectionNames();
db.getSiblingDB('admin').createRole({
  role: 'inventoryApp',
  privileges: [
    ...names.filter(n => !appendOnly.includes(n)).map(n => ({ resource: { db: dbName, collection: n }, actions: ['find','insert','update','remove','createIndex','collMod'] })),
    ...appendOnly.map(n => ({ resource: { db: dbName, collection: n }, actions: ['find','insert','createIndex'] })),
    { resource: { db: dbName, collection: '' }, actions: ['changeStream', 'listCollections'] },
  ],
  roles: [],
});
db.getSiblingDB('admin').createUser({ user: 'inventory_app', pwd: passwordPrompt(), roles: [{ role: 'inventoryApp', db: 'admin' }] });
db.getSiblingDB('admin').createUser({ user: 'inventory_readonly', pwd: passwordPrompt(), roles: [{ role: 'read', db: dbName }] }); // reports, backups
`;

if (require.main === module) {
  require('fs').writeFileSync(require('path').join(__dirname, 'roles.mongosh.js'), script.trimStart());
  console.log('wrote src/db/roles.mongosh.js');
}
module.exports = { APPEND_ONLY };
