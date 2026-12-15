'use strict';
/**
 * Shared schema helpers used by every model.
 *
 *  - auditFields: createdBy / updatedBy plus Mongoose timestamps (createdAt / updatedAt).
 *  - immutable:   blocks updates and deletes at the ODM level for insert-only collections
 *                 (stock_movements, audit_logs, receipts). The DB user should also lack
 *                 update/remove privileges on those collections (see src/db/roles.js).
 *  - money:       integer paisa, never floating point.
 */
const { Schema } = require('mongoose');

const ObjectId = Schema.Types.ObjectId;

/** Integer paisa, >= 0 unless `allowNegative`. */
function money(opts = {}) {
  const { required = true, allowNegative = false, default: def } = opts;
  return {
    type: Number,
    required,
    ...(def !== undefined ? { default: def } : {}),
    ...(allowNegative ? {} : { min: [0, '{PATH} cannot be negative'] }),
    validate: { validator: Number.isSafeInteger, message: '{PATH} must be an integer amount in paisa' },
  };
}

/** Positive integer quantity (pieces). */
function qty(opts = {}) {
  const { min = 1, required = true, default: def } = opts;
  return {
    type: Number,
    required,
    min,
    ...(def !== undefined ? { default: def } : {}),
    validate: { validator: Number.isSafeInteger, message: '{PATH} must be a whole number' },
  };
}

/** createdBy / updatedBy + timestamps. Call `doc.$locals.userId = req.user._id` or pass {userId} in options. */
function auditFields(schema, { updatable = true } = {}) {
  schema.add({
    createdBy: { type: ObjectId, ref: 'User', default: null, immutable: true },
    ...(updatable ? { updatedBy: { type: ObjectId, ref: 'User', default: null } } : {}),
  });
  schema.set('timestamps', updatable ? true : { createdAt: true, updatedAt: false });

  schema.pre('save', function setActor() {
    const uid = this.$locals && this.$locals.userId;
    if (uid) {
      if (this.isNew && !this.createdBy) this.createdBy = uid;
      if (updatable) this.updatedBy = uid;
    }
  });

  if (updatable) {
    // Query updates: Model.updateOne(filter, update, { userId })
    schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], function setUpdater() {
      const uid = this.getOptions().userId;
      if (uid) this.set({ updatedBy: uid });
    });
  }
}

const BLOCKED_OPS = [
  'updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace',
  'deleteOne', 'deleteMany', 'findOneAndDelete',
];

/** Insert-only collections: any update or delete throws. */
function immutable(schema, { name }) {
  for (const op of BLOCKED_OPS) {
    schema.pre(op, { document: false, query: true }, function block() {
      throw Object.assign(new Error(`${name} is append-only: ${op} is not allowed`), { code: 'IMMUTABLE_COLLECTION' });
    });
  }
  schema.pre('save', function blockResave() {
    if (!this.isNew) throw Object.assign(new Error(`${name} is append-only: documents cannot be modified`), { code: 'IMMUTABLE_COLLECTION' });
  });
  schema.pre('deleteOne', { document: true, query: false }, function blockDocDelete() {
    throw Object.assign(new Error(`${name} is append-only: delete is not allowed`), { code: 'IMMUTABLE_COLLECTION' });
  });
}

/** Default JSON shape: id instead of _id, no __v. */
function cleanJSON(schema) {
  schema.set('toJSON', {
    virtuals: true,
    versionKey: false,
    transform(_doc, ret) {
      ret.id = ret._id;
      delete ret._id;
      return ret;
    },
  });
}

/** Snapshot of a reference, so history still reads correctly if the source record changes later. */
const refSnapshot = {
  kind: { type: String, required: true },
  id: { type: ObjectId, required: true },
  number: { type: String },
};

module.exports = { ObjectId, money, qty, auditFields, immutable, cleanJSON, refSnapshot };
