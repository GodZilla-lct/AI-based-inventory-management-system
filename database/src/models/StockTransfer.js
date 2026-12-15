'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, qty, auditFields, cleanJSON } = require('./plugins/common');
const { TRANSFER_STATUS } = require('../config/enums');

const TransferLineSchema = new Schema({
  variantId: { type: ObjectId, ref: 'Variant', required: true },
  sku: { type: String, required: true },
  quantity: qty(),
  receivedQty: qty({ min: 0, default: 0 }),
  discrepancyNote: { type: String, maxlength: 200 },
});

/**
 * stock_transfers: warehouse -> shop (or shop -> shop).
 * draft -> in_transit (writes transfer_out at source) -> received / partially_received (writes transfer_in at destination).
 * Short receipts leave the difference visible as a discrepancy instead of vanishing.
 */
const StockTransferSchema = new Schema({
  number: { type: String, required: true }, // TR-00012
  fromLocationId: { type: ObjectId, ref: 'Location', required: true },
  toLocationId: { type: ObjectId, ref: 'Location', required: true },
  lines: {
    type: [TransferLineSchema],
    validate: [
      { validator: (l) => l.length > 0, message: 'a transfer needs at least one line' },
      { validator: (l) => new Set(l.map((x) => String(x.variantId))).size === l.length, message: 'each variant may appear only once' },
    ],
  },
  status: { type: String, enum: TRANSFER_STATUS, default: 'draft' },
  dispatchedAt: Date,
  dispatchedBy: { type: ObjectId, ref: 'User' },
  receivedAt: Date,
  receivedBy: { type: ObjectId, ref: 'User' },
  dispatchId: { type: ObjectId, ref: 'Dispatch', default: null }, // future dispatch module
  note: { type: String, maxlength: 300 },
}, { collection: 'stock_transfers' });

auditFields(StockTransferSchema);
cleanJSON(StockTransferSchema);

StockTransferSchema.pre('validate', function checks() {
  if (this.fromLocationId && this.toLocationId && this.fromLocationId.equals(this.toLocationId)) {
    this.invalidate('toLocationId', 'source and destination must differ');
  }
  for (const l of this.lines || []) if (l.receivedQty > l.quantity) this.invalidate('lines', 'received more than was sent');
});

StockTransferSchema.index({ number: 1 }, { unique: true });
StockTransferSchema.index({ toLocationId: 1, status: 1, createdAt: -1 });
StockTransferSchema.index({ fromLocationId: 1, status: 1, createdAt: -1 });

module.exports = model('StockTransfer', StockTransferSchema);
