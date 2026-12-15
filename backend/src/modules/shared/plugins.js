// Insert-only collections (ledger, audit, receipts): block every update/delete at the model level.
function appendOnly(schema) {
  const block = function () { throw new Error('This collection is append-only; updates and deletes are not allowed.'); };
  ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete']
    .forEach((op) => schema.pre(op, block));
}
module.exports = { appendOnly };
