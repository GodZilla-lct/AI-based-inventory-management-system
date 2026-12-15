const mongoose = require('mongoose');
const { appendOnly } = require('../shared/plugins');

// One customer or retailer return against a sale. Append-only: a return is never edited, only added.
const returnLineSchema = new mongoose.Schema({
  lineIndex: { type: Number, required: true }, // position in sale.lineItems
  variantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Variant', required: true },
  sku: String,
  name: String,
  quantity: { type: Number, required: true, min: 1 },
  unitRefund: { type: Number, required: true, min: 0 }, // paisa actually paid per piece, after discounts
  condition: { type: String, enum: ['restockable', 'damaged'], required: true }, // restockable goes back to stock
  reason: String,
}, { _id: false });

const saleReturnSchema = new mongoose.Schema({
  number: { type: String, required: true, unique: true }, // RET-00001
  saleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', required: true, index: true },
  saleNumber: String,
  channel: String,
  locationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', required: true },
  retailerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Retailer' },
  lines: { type: [returnLineSchema], validate: (v) => v.length > 0 },
  totalValue: { type: Number, required: true, min: 0 },
  balanceReduced: { type: Number, default: 0, min: 0 }, // part that cancelled money still owed
  refundAmount: { type: Number, default: 0, min: 0 }, // part paid back to the customer
  refundMode: { type: String, enum: ['reduce_balance', 'refund', 'mixed'], required: true },
  refundMethod: String,
  refundPaymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment' },
  creditNoteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Receipt' },
  creditNoteNumber: String,
  idempotencyKey: { type: String, required: true, unique: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });
saleReturnSchema.index({ createdAt: -1 });
saleReturnSchema.index({ locationId: 1, createdAt: -1 });
appendOnly(saleReturnSchema);

module.exports = mongoose.model('SaleReturn', saleReturnSchema, 'sale_returns');
