'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, money, immutable, auditFields, cleanJSON } = require('./plugins/common');
const { RECEIPT_TYPES, PAYMENT_METHODS } = require('../config/enums');

const ReceiptItemSchema = new Schema({
  sku: String, name: String, size: String, color: String,
  quantity: Number, unitPrice: Number, discount: Number, lineTotal: Number,
}, { _id: false });

/**
 * receipts: immutable, HMAC-SHA256 signed. One receipt per completed payment; a refund creates a
 * credit_note that points to the original. Never edited or deleted (no route, ODM hook blocks it,
 * DB role lacks update/remove).
 * signature = HMAC_SHA256(RECEIPT_HMAC_SECRET, canonicalJSON(signedPayload)), stored as hex.
 * GET /receipts/verify/:number recomputes it and returns valid / invalid (each check is audited).
 */
const ReceiptSchema = new Schema({
  number: { type: String, required: true, match: /^(R|CN)-\d{5,}$/ }, // R-00921, CN-00031
  type: { type: String, enum: RECEIPT_TYPES, required: true },
  saleId: { type: ObjectId, ref: 'Sale', required: true },
  saleNumber: { type: String, required: true },
  paymentId: { type: ObjectId, ref: 'Payment', required: true }, // the payment, or the refund payment for a credit note
  originalReceiptId: { type: ObjectId, ref: 'Receipt', default: null },
  locationId: { type: ObjectId, ref: 'Location', required: true },
  retailerId: { type: ObjectId, ref: 'Retailer', default: null },
  // signed snapshot
  signedPayload: {
    number: String, type: { type: String }, saleNumber: String, paymentNumber: String,
    issuedAt: Date, locationName: String, partyName: String,
    method: { type: String, enum: PAYMENT_METHODS },
    items: [ReceiptItemSchema],
    saleTotal: Number, amount: Number, balanceAfter: Number, issuedByName: String,
  },
  amount: money(),
  signature: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  signatureAlg: { type: String, default: 'HMAC-SHA256' },
  keyVersion: { type: Number, default: 1 }, // allows rotating RECEIPT_HMAC_SECRET later
  issuedAt: { type: Date, default: Date.now },
  issuedBy: { type: ObjectId, ref: 'User', required: true },
}, { collection: 'receipts' });

auditFields(ReceiptSchema, { updatable: false });
immutable(ReceiptSchema, { name: 'receipts' });
cleanJSON(ReceiptSchema);

ReceiptSchema.pre('validate', function rules() {
  if (this.type === 'credit_note' && !this.originalReceiptId) this.invalidate('originalReceiptId', 'credit notes must reference the original receipt');
  if (this.type === 'receipt' && !this.number.startsWith('R-')) this.invalidate('number', 'receipts use R- numbers');
  if (this.type === 'credit_note' && !this.number.startsWith('CN-')) this.invalidate('number', 'credit notes use CN- numbers');
});

ReceiptSchema.index({ number: 1 }, { unique: true });
// a payment can produce only one receipt, even if the confirmation arrives twice
ReceiptSchema.index({ paymentId: 1, type: 1 }, { unique: true });
ReceiptSchema.index({ saleId: 1, issuedAt: 1 });
ReceiptSchema.index({ retailerId: 1, issuedAt: -1 });
ReceiptSchema.index({ originalReceiptId: 1 }, { partialFilterExpression: { type: 'credit_note' } });

module.exports = model('Receipt', ReceiptSchema);
