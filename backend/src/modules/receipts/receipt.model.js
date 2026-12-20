const mongoose = require('mongoose');
const { appendOnly } = require('../shared/plugins');

// Immutable signed receipt (one per completed payment) or credit note (one per refund).
const receiptSchema = new mongoose.Schema({
  number: { type: String, required: true, unique: true },
  type: { type: String, enum: ['receipt', 'credit_note'], required: true },
  saleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', required: true, index: true },
  saleNumber: String,
  paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', required: true },
  retailerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Retailer', index: true },
  locationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location' },
  locationName: String,
  customerName: String,
  items: [{ _id: false, name: String, sku: String, quantity: Number, unitPrice: Number, lineTotal: Number }],
  saleTotal: Number,
  amount: { type: Number, required: true }, // paisa covered by this payment
  tendered: Number,
  change: Number,
  balanceAfter: Number,
  method: String,
  issuedAt: { type: Date, required: true },
  issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  issuedByName: String,
  originalReceiptId: { type: mongoose.Schema.Types.ObjectId, ref: 'Receipt' },
  originalReceiptNumber: String,
  signature: { type: String, required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });
// A payment can have only one receipt and only one credit note.
receiptSchema.index({ paymentId: 1, type: 1 }, { unique: true });
receiptSchema.index({ issuedAt: -1 });
receiptSchema.index({ locationId: 1, issuedAt: -1 });
receiptSchema.index({ retailerId: 1, issuedAt: -1 });
receiptSchema.index({ saleNumber: 1 });
appendOnly(receiptSchema);

module.exports = mongoose.model('Receipt', receiptSchema, 'receipts');
