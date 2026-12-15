'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, money, qty, auditFields, cleanJSON } = require('./plugins/common');
const { SALE_CHANNELS, SALE_STATUS, PAYMENT_SUMMARY_STATUS, RETURN_SUMMARY_STATUS, FULFILMENT_STATUS } = require('../config/enums');

/** Line item. Product details are snapshotted so old sales read correctly after a rename or price change. */
const SaleLineSchema = new Schema({
  variantId: { type: ObjectId, ref: 'Variant', required: true },
  productId: { type: ObjectId, ref: 'Product', required: true },
  sku: { type: String, required: true },
  productName: { type: String, required: true },
  size: { type: String, required: true },
  color: { type: String, required: true },
  quantity: qty(),
  unitPrice: money(),           // price actually charged per piece
  listPrice: money(),           // catalogue price at the time (selling or wholesale)
  unitCost: money(),            // cost snapshot for profit reports (hidden without variant:read_cost)
  discount: money({ default: 0 }), // line discount total, paisa
  lineTotal: money(),           // quantity * unitPrice - discount
  returnedQty: qty({ min: 0, default: 0 }),
  // decremented with a conditional update when a return is made: { returnableQty: { $gte: n } }
  returnableQty: qty({ min: 0 }),
});

/**
 * sales: shop sales (channel=shop, number S-xxxxx) and staff-entered retailer orders
 * (channel=retailer, number RO-xxxx). Stock is deducted when the sale is confirmed.
 *
 * Money identity (all paisa), checked on every save:
 *   total      = subtotal - discountTotal + taxTotal
 *   balanceDue = total - returnedAmount - amountPaid + amountRefunded   (never negative)
 */
const SaleSchema = new Schema({
  number: { type: String, required: true, match: /^(S-\d{5,}|RO-\d{4,})$/ },
  channel: { type: String, enum: SALE_CHANNELS, required: true },
  locationId: { type: ObjectId, ref: 'Location', required: true }, // shop, or the warehouse fulfilling a retailer order
  retailerId: { type: ObjectId, ref: 'Retailer', default: null },
  retailerName: String, // snapshot
  customer: { name: { type: String, trim: true }, phone: { type: String, trim: true } }, // optional walk-in details
  lines: {
    type: [SaleLineSchema],
    validate: [
      { validator: (l) => l.length > 0 && l.length <= 200, message: 'a sale needs 1 to 200 lines' },
      { validator: (l) => new Set(l.map((x) => String(x.variantId))).size === l.length, message: 'merge duplicate variants into one line' },
    ],
  },
  itemCount: { type: Number, min: 1 }, // total pieces
  subtotal: money(),
  orderDiscount: money({ default: 0 }),
  discountTotal: money({ default: 0 }), // line discounts + order discount
  taxTotal: money({ default: 0 }),
  total: money(),
  // payment summary, maintained by payments.service in the same transaction as the payment
  amountPaid: money({ default: 0 }),
  amountPending: money({ default: 0 }), // pending COD / bank transfer not yet confirmed
  amountRefunded: money({ default: 0 }),
  returnedAmount: money({ default: 0 }), // value of returned goods (from sale_returns)
  balanceDue: money(),
  paymentStatus: { type: String, enum: PAYMENT_SUMMARY_STATUS, default: 'unpaid' },
  dueDate: { type: Date, default: null }, // retailer orders: createdAt + creditTermsDays
  // lifecycle
  status: { type: String, enum: SALE_STATUS, required: true },
  returnStatus: { type: String, enum: RETURN_SUMMARY_STATUS, default: 'none' },
  fulfilmentStatus: { type: String, enum: FULFILMENT_STATUS, default: 'not_required' },
  creditApproval: {
    required: { type: Boolean, default: false },
    requestedAmount: money({ required: false }),
    approvedBy: { type: ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    note: String,
  },
  cancelledAt: Date,
  cancelledBy: { type: ObjectId, ref: 'User' },
  cancelReason: { type: String, maxlength: 300 },
  idempotencyKey: { type: String, required: true }, // UUID from the client, stops double-submits
  dispatchId: { type: ObjectId, ref: 'Dispatch', default: null },
  note: { type: String, maxlength: 500 },
  soldAt: { type: Date, default: Date.now }, // business date (seed data can back-date)
}, { collection: 'sales', optimisticConcurrency: true });

auditFields(SaleSchema);
cleanJSON(SaleSchema);

SaleSchema.pre('validate', function moneyIdentity() {
  if (this.channel === 'retailer' && !this.retailerId) this.invalidate('retailerId', 'retailer orders need a retailer');
  if (this.channel === 'shop' && this.retailerId) this.invalidate('retailerId', 'shop sales cannot have a retailer');
  if (this.channel === 'shop' && !this.number.startsWith('S-')) this.invalidate('number', 'shop sales use S- numbers');
  if (this.channel === 'retailer' && !this.number.startsWith('RO-')) this.invalidate('number', 'retailer orders use RO- numbers');

  let subtotal = 0; let lineDisc = 0; let pieces = 0;
  for (const l of this.lines) {
    if (l.discount > l.quantity * l.unitPrice) this.invalidate('lines', `discount on ${l.sku} exceeds the line value`);
    if (l.lineTotal !== l.quantity * l.unitPrice - l.discount) this.invalidate('lines', `lineTotal of ${l.sku} is wrong`);
    if (l.returnedQty + l.returnableQty !== l.quantity) this.invalidate('lines', `returned + returnable must equal quantity on ${l.sku}`);
    subtotal += l.quantity * l.unitPrice; lineDisc += l.discount; pieces += l.quantity;
  }
  if (this.subtotal !== subtotal) this.invalidate('subtotal', 'subtotal does not match lines');
  if (this.discountTotal !== lineDisc + this.orderDiscount) this.invalidate('discountTotal', 'discountTotal does not match');
  if (this.total !== this.subtotal - this.discountTotal + this.taxTotal) this.invalidate('total', 'total does not match');
  this.itemCount = pieces;

  if (this.amountRefunded > this.amountPaid) this.invalidate('amountRefunded', 'cannot refund more than was paid');
  if (this.returnedAmount > this.total) this.invalidate('returnedAmount', 'returns exceed the sale total');
  const due = this.total - this.returnedAmount - this.amountPaid + this.amountRefunded;
  if (due < 0) this.invalidate('amountPaid', 'payments exceed what is owed (overpayment)');
  if (this.balanceDue !== due) this.invalidate('balanceDue', `balanceDue should be ${due}`);
  if (this.amountPending > this.balanceDue) this.invalidate('amountPending', 'pending payments exceed balance due');
});

/** Derives paymentStatus from the money fields. Call after any payment/refund/return change. */
SaleSchema.statics.derivePaymentStatus = function derive(s) {
  if (s.amountRefunded > 0 && s.amountRefunded >= s.amountPaid) return 'refunded';
  if (s.amountRefunded > 0) return 'partially_refunded';
  if (s.balanceDue === 0) return 'paid';
  if (s.amountPaid > 0) return 'partial';
  return 'unpaid';
};

SaleSchema.index({ number: 1 }, { unique: true });
SaleSchema.index({ idempotencyKey: 1 }, { unique: true });
SaleSchema.index({ locationId: 1, soldAt: -1 });                         // shop sales list, ABAC by location
SaleSchema.index({ retailerId: 1, soldAt: -1 });                         // retailer "My orders"
SaleSchema.index({ channel: 1, status: 1, soldAt: -1 });                 // dashboard and reports
SaleSchema.index({ paymentStatus: 1, dueDate: 1 }, { partialFilterExpression: { channel: 'retailer' } }); // overdue scan
SaleSchema.index({ createdBy: 1, soldAt: -1 });                          // salesperson's own sales
SaleSchema.index({ 'lines.variantId': 1, soldAt: -1 });                  // trend analysis, variant sales history
SaleSchema.index({ status: 1, 'creditApproval.required': 1 }, { partialFilterExpression: { status: 'pending_approval' } });

module.exports = model('Sale', SaleSchema);
