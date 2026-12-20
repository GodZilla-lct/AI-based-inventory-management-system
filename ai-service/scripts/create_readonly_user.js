// Creates the MongoDB user the AI service connects as. It can only run `find` (which covers
// aggregate) on the collections the assistant's templates read. It cannot see users, sessions,
// payments, receipts or the audit log, and it cannot insert, update or delete anything.
//
// Run once as an admin, with MongoDB auth enabled:
//   mongosh "mongodb://<admin>@localhost:27017/admin" --file scripts/create_readonly_user.js
// It asks for the new user's password. Then set in ai-service/.env:
//   AI_MONGO_URI=mongodb://stocksense_ai:<password>@localhost:27017/stocksense?authSource=admin&replicaSet=rs0
//   AI_REQUIRE_READONLY_DB=1
const dbName = typeof DB_NAME !== 'undefined' ? DB_NAME : 'stocksense';
const collections = ['products', 'variants', 'categories', 'locations', 'stock_levels', 'sales', 'retailers'];
const admin = db.getSiblingDB('admin');
const privileges = collections.map((c) => ({ resource: { db: dbName, collection: c }, actions: ['find'] }));

if (admin.getRole('stocksenseAiReader')) {
  admin.updateRole('stocksenseAiReader', { privileges, roles: [] });
} else {
  admin.createRole({ role: 'stocksenseAiReader', privileges, roles: [] });
}
const pwd = typeof AI_PASSWORD !== 'undefined' ? AI_PASSWORD : passwordPrompt();
if (admin.getUser('stocksense_ai')) {
  admin.updateUser('stocksense_ai', { pwd, roles: [{ role: 'stocksenseAiReader', db: 'admin' }] });
} else {
  admin.createUser({ user: 'stocksense_ai', pwd, roles: [{ role: 'stocksenseAiReader', db: 'admin' }] });
}
print(`stocksense_ai can read ${collections.join(', ')} in ${dbName}, and nothing else.`);
