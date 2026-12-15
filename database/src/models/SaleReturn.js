'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, money, qty, auditFields, cleanJSON } = require('./plugins/common');
const { RETURN_STATUS, RETURN_CONDITIONS, REFUND_MODES } = require('../config/enums');

const ReturnLineSchema = new Schema({
  saleLineId: { type: ObjectId, required: true },
  variantId: { type: ObjectId, ref: 'Variant', required: true },
  sku: { type: String, required: true },
  quantity: qty(),
  unitRefund: money(), // net price paid per piece (after line + order discount share)
  condition: { type: String, enum: RETURN_CONDITIONS, required: true }, // restockable -> sale_return movement; damaged -> no restock
  reason: { type: String, maxlength: 200 },
}, { _id: false });

/**
 * sale_returns: goods coming back from a shop customer or a retailer.
 * Guard against "return more than sold": each line decrements sales.lines.returnableQty with a
 * conditional update ({ 'lines._id': id, 'lines.returnableQty': { $gte: n } } via $elemMatch) in the
 * same transaction. A refund (payment kind=refund + credit note) or a balance reduction follows.
 */
const SaleReturnSchema = new Schema({
  number: { type: String, required: true }, // RET-00031
  saleId: { type: ObjectId, ref: 'Sale', required: true },
  saleNumber: { type: String, required: true },
  locationId: { type: ObjectId, ref: 'Location', required: true }, // where the goods are received back
  retailerId: { type: ObjectId, ref: 'Retailer', default: null },
  lines: { type: [ReturnLineSchema], validate: (l) => l.length > 0 },
  totalValue: money(),
  refundMode: { type: String, enum: REFUND_MODES, required: true },
  refundPaymentId: { type: ObjectId, ref: 'Payment', default: null },
  creditNoteId: { type: ObjectId, ref: 'Receipt', default: null },
  status: { type: String, enum: RETURN_STATUS, default: 'completed' },
  idempotencyKey: { type: String, required: true },
  returnedAt: { type: Date, default: Date.now },
}, { collection: 'sale_returns' });

auditFields(SaleReturnSchema);
cleanJSON(SaleReturnSchema);
SaleReturnSchema.pre('validate', function total() {
  const sum = (this.lines || []).reduce((s, l) => s + l.quantity * l.unitRefund, 0);
  if (sum !== this.totalValue) this.invalidate('totalValue', 'totalValue does not match lines');
});

SaleReturnSchema.index({ number: 1 }, { unique: true });
SaleReturnSchema.index({ idempotencyKey: 1 }, { unique: true });
SaleReturnSchema.index({ saleId: 1 });
SaleReturnSchema.index({ locationId: 1, returnedAt: -1 });
SaleReturnSchema.index({ retailerId: 1, returnedAt: -1 });

module.exports = model('SaleReturn', SaleReturnSchema);
