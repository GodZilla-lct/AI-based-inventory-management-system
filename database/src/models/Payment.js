'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, money, auditFields, cleanJSON } = require('./plugins/common');
const { PAYMENT_METHODS, PAYMENT_KINDS, PAYMENT_STATUS, PAYMENT_TRANSITIONS, PAYMENT_PROVIDERS } = require('../config/enums');

const StatusEventSchema = new Schema({
  from: { type: String, default: null },
  to: { type: String, required: true },
  at: { type: Date, default: Date.now },
  by: { type: ObjectId, ref: 'User', default: null }, // null = provider callback / system
  note: String,
}, { _id: false });

/**
 * payments: every payment attempt and every refund, as its own document. A sale can have many
 * (partial payments for retailers). kind=refund rows point to the payment they refund.
 *
 * State machine (PAYMENT_TRANSITIONS): pending -> completed | failed | cancelled;
 * completed -> partially_refunded | refunded. Anything else is rejected.
 * A payment becomes completed only on verified provider confirmation, or staff confirmation for cash/COD.
 */
const PaymentSchema = new Schema({
  number: { type: String, required: true }, // PAY-000123
  kind: { type: String, enum: PAYMENT_KINDS, default: 'payment' },
  saleId: { type: ObjectId, ref: 'Sale', required: true },
  saleNumber: { type: String, required: true },
  retailerId: { type: ObjectId, ref: 'Retailer', default: null },
  locationId: { type: ObjectId, ref: 'Location', required: true },
  method: { type: String, enum: PAYMENT_METHODS, required: true },
  amount: { ...money(), min: [1, 'amount must be greater than zero'] },
  refundedAmount: money({ default: 0 }), // for kind=payment: sum of completed refunds against it
  originalPaymentId: { type: ObjectId, ref: 'Payment', default: null }, // for kind=refund
  status: { type: String, enum: PAYMENT_STATUS, default: 'pending' },
  statusHistory: { type: [StatusEventSchema], default: [] },
  provider: { type: String, enum: PAYMENT_PROVIDERS, default: 'manual' },
  providerRef: { type: String, default: undefined },  // transaction id from provider / bank reference
  idempotencyKey: { type: String, required: true },    // from the client (UUID) or provider callback id
  reference: { type: String, trim: true, maxlength: 100 }, // cheque no., bank slip no.
  // never store card numbers, wallet PINs or account credentials (NFR-10)
  receivedBy: { type: ObjectId, ref: 'User', default: null },
  confirmedBy: { type: ObjectId, ref: 'User', default: null },
  confirmedAt: { type: Date, default: null },
  failureReason: String,
  receiptId: { type: ObjectId, ref: 'Receipt', default: null },
  paidAt: { type: Date, default: Date.now },
}, { collection: 'payments', optimisticConcurrency: true });

auditFields(PaymentSchema);
cleanJSON(PaymentSchema);

PaymentSchema.statics.canTransition = (from, to) => (PAYMENT_TRANSITIONS[from] || []).includes(to);
PaymentSchema.methods.assertTransition = function assertTransition(to) {
  if (!PaymentSchema.statics.canTransition(this.status, to)) {
    throw Object.assign(new Error(`invalid payment transition ${this.status} -> ${to}`), { code: 'INVALID_TRANSITION', status: 409 });
  }
};

PaymentSchema.pre('validate', function rules() {
  if (this.kind === 'refund' && !this.originalPaymentId) this.invalidate('originalPaymentId', 'refunds must point to the original payment');
  if (this.kind === 'payment' && this.originalPaymentId) this.invalidate('originalPaymentId', 'only refunds have originalPaymentId');
  if (this.refundedAmount > this.amount) this.invalidate('refundedAmount', 'refunded more than the payment amount');
  if (['jazzcash', 'easypaisa'].includes(this.method) && this.status === 'completed' && !this.providerRef) {
    this.invalidate('providerRef', 'digital payments need a verified provider reference before completion');
  }
});

PaymentSchema.index({ number: 1 }, { unique: true });
PaymentSchema.index({ idempotencyKey: 1 }, { unique: true });                           // duplicate request
PaymentSchema.index({ provider: 1, providerRef: 1 }, { unique: true, partialFilterExpression: { providerRef: { $type: 'string' } } }); // duplicate provider confirmation
PaymentSchema.index({ saleId: 1, createdAt: 1 });
PaymentSchema.index({ retailerId: 1, paidAt: -1 });
PaymentSchema.index({ locationId: 1, paidAt: -1 });
PaymentSchema.index({ status: 1, method: 1, paidAt: -1 });                              // pending COD list, payment report
PaymentSchema.index({ originalPaymentId: 1 }, { partialFilterExpression: { kind: 'refund' } });

module.exports = model('Payment', PaymentSchema);
