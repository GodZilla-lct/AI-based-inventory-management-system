const mongoose = require('mongoose');

const PAYMENT_METHODS = ['cash', 'bank_transfer', 'digital', 'cod'];
// Allowed transitions; anything else is rejected.
const TRANSITIONS = { pending: ['completed', 'failed'], completed: ['refunded'], failed: [], refunded: [] };

const paymentSchema = new mongoose.Schema({
  saleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', required: true, index: true },
  saleNumber: String,
  kind: { type: String, enum: ['payment', 'refund'], default: 'payment' }, // refund = money paid back for returned items
  retailerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Retailer', index: true },
  locationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location' },
  method: { type: String, enum: PAYMENT_METHODS, required: true },
  provider: String, // "jazzcash", "easypaisa" for digital
  amount: { type: Number, required: true, min: 1 }, // paisa
  tendered: Number, // cash handed over (paisa), for change
  reference: String, // bank ref / wallet transaction id typed by staff
  status: { type: String, enum: Object.keys(TRANSITIONS), default: 'pending', index: true },
  idempotencyKey: { type: String, required: true, unique: true },
  providerRef: String,
  statusHistory: [{ status: String, at: Date, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, note: String }],
  completedAt: Date,
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
paymentSchema.index({ createdAt: -1 });
paymentSchema.index({ locationId: 1, createdAt: -1 });
paymentSchema.index({ retailerId: 1, createdAt: -1 });
// Unique only when present (a provider reference can never be recorded twice).
paymentSchema.index({ providerRef: 1 }, { unique: true, partialFilterExpression: { providerRef: { $type: 'string' } } });

module.exports = mongoose.model('Payment', paymentSchema, 'payments');
module.exports.PAYMENT_METHODS = PAYMENT_METHODS;
module.exports.TRANSITIONS = TRANSITIONS;
