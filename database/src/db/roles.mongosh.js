const dbName = 'inventory';
const appendOnly = ["audit_logs","stock_movements","receipts"];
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
