/**
 * Tiny in-process cache for reference data that rarely changes (categories, the list of locations).
 * Entries live for a short TTL and are also cleared the moment the model is written through Mongoose,
 * so an edit shows up on the next request. Never use this for stock levels, sales, payments or balances:
 * those must always be read fresh from the database.
 */
const store = new Map();

function cached(key, ttlMs, load) {
  const hit = store.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const value = Promise.resolve().then(load);
  store.set(key, { value, expires: Date.now() + ttlMs });
  value.catch(() => store.delete(key)); // never keep a failed load
  return value;
}

const invalidate = (prefix) => { for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k); };
const clearAll = () => store.clear();

// Clears the cache whenever documents of this schema are written through Mongoose.
function invalidateOnWrite(schema, prefix) {
  const clear = () => invalidate(prefix);
  schema.post('save', clear);
  schema.post('insertMany', clear);
  ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete'].forEach((op) => schema.post(op, clear));
}

module.exports = { cached, invalidate, clearAll, invalidateOnWrite };
