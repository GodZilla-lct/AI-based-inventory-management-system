'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, immutable, cleanJSON, auditFields } = require('./plugins/common');
const { MOVEMENT_TYPES, ADJUSTMENT_REASONS } = require('../config/enums');

/**
 * stock_movements: append-only stock ledger. One row per variant per location per change.
 * `quantity` is signed (+ in, - out). `balanceAfter` is the stock_levels.quantity returned
 * by the conditional update in the same transaction, so the history shows a running balance.
 * Mistakes are fixed with a new adjustment row, never by editing a row.
 */
const StockMovementSchema = new Schema({
  variantId: { type: ObjectId, ref: 'Variant', required: true },
  productId: { type: ObjectId, ref: 'Product', required: true },
  locationId: { type: ObjectId, ref: 'Location', required: true },
  type: { type: String, enum: Object.keys(MOVEMENT_TYPES), required: true },
  quantity: { type: Number, required: true, validate: [
    { validator: Number.isSafeInteger, message: 'quantity must be a whole number' },
    { validator: (v) => v !== 0, message: 'quantity cannot be zero' },
  ] },
  balanceAfter: { type: Number, required: true, min: 0 },
  reason: { type: String, enum: [...ADJUSTMENT_REASONS, null], default: null },
  note: { type: String, maxlength: 300 },
  // what caused the movement: sale, transfer, return, adjustment, purchase_order, opening, reconcile
  ref: {
    kind: { type: String, enum: ['sale', 'transfer', 'return', 'adjustment', 'purchase_order', 'opening', 'reconcile'], required: true },
    id: { type: ObjectId, default: null },
    number: { type: String, default: null }, // S-10477, TR-0012
    lineId: { type: ObjectId, default: null },
  },
  unitCost: { type: Number, min: 0, default: null }, // paisa, for stock valuation and profit reports
  occurredAt: { type: Date, default: Date.now },
}, { collection: 'stock_movements' });

auditFields(StockMovementSchema, { updatable: false });
immutable(StockMovementSchema, { name: 'stock_movements' });
cleanJSON(StockMovementSchema);

StockMovementSchema.pre('validate', function signAndReason() {
  const sign = MOVEMENT_TYPES[this.type];
  if (sign === 1 && this.quantity < 0) this.invalidate('quantity', `${this.type} must be positive`);
  if (sign === -1 && this.quantity > 0) this.invalidate('quantity', `${this.type} must be negative`);
  if (this.type.startsWith('adjustment') && !this.reason) this.invalidate('reason', 'adjustments need a reason');
});

// History of one variant at one location (stock screen "recent movements")
StockMovementSchema.index({ variantId: 1, locationId: 1, occurredAt: -1 });
// Location activity feed and reports by date
StockMovementSchema.index({ locationId: 1, occurredAt: -1 });
StockMovementSchema.index({ type: 1, occurredAt: -1 });
// Idempotency: the same sale line / transfer line cannot be applied twice for the same type
StockMovementSchema.index(
  { 'ref.kind': 1, 'ref.id': 1, 'ref.lineId': 1, type: 1, locationId: 1 },
  { unique: true, partialFilterExpression: { 'ref.lineId': { $type: 'objectId' } }, name: 'uniq_ref_line_movement' },
);

module.exports = model('StockMovement', StockMovementSchema);
