const mongoose = require('mongoose');

const lineItemSchema = new mongoose.Schema({
  variantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Variant', required: true },
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  sku: String,
  name: String, // snapshot: "Denim Jacket · M / Black"
  quantity: { type: Number, required: true, min: 1 },
  unitPrice: { type: Number, required: true, min: 0 }, // paisa
  unitCost: { type: Number, min: 0 }, // paisa snapshot for profit reports
  discount: { type: Number, default: 0, min: 0 }, // paisa, per line
  lineTotal: { type: Number, required: true, min: 0 }, // paisa
  returnedQty: { type: Number, default: 0, min: 0 },
  returnableQty: { type: Number, min: 0 }, // quantity - returnedQty; decremented conditionally so a line can never be over-returned
}, { _id: false });
// A new line can return everything that was sold.
lineItemSchema.pre('validate', function setReturnable() { if (this.returnableQty == null) this.returnableQty = this.quantity - (this.returnedQty || 0); });

const saleSchema = new mongoose.Schema({
  number: { type: String, required: true, unique: true },
  channel: { type: String, enum: ['shop', 'retailer'], required: true },
  locationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', required: true },
  retailerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Retailer' },
  lineItems: { type: [lineItemSchema], validate: (v) => v.length > 0 },
  itemCount: Number,
  subtotal: { type: Number, required: true },
  discount: { type: Number, default: 0 },
  total: { type: Number, required: true, min: 0 },
  amountPaid: { type: Number, default: 0 },
  amountPending: { type: Number, default: 0 },
  amountRefunded: { type: Number, default: 0 },
  returnedAmount: { type: Number, default: 0 }, // paisa value of items returned (see sale_returns)
  balanceDue: { type: Number, required: true },
  paymentStatus: { type: String, enum: ['unpaid', 'partial', 'paid', 'refunded', 'partially_refunded'], default: 'unpaid' },
  status: { type: String, enum: ['completed', 'cancelled'], default: 'completed', index: true },
  dispatchStatus: { type: String, enum: ['none', 'confirmed', 'packed', 'dispatched', 'delivered', 'returned'], default: 'none' },
  dueDate: Date,
  note: String,
  idempotencyKey: String, // blocks a double-submitted sale
  cancelledAt: Date,
  cancelReason: String,
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });
saleSchema.index({ createdAt: -1 });
saleSchema.index({ channel: 1, createdAt: -1 });
saleSchema.index({ locationId: 1, createdAt: -1 });
saleSchema.index({ retailerId: 1, createdAt: -1 });
saleSchema.index({ 'lineItems.variantId': 1 });
// Dashboard cards and reports: completed sales in a date range, optionally for one shop.
saleSchema.index({ status: 1, createdAt: -1 });
saleSchema.index({ locationId: 1, status: 1, createdAt: -1 });
// Sales list filters: "my sales" and payment status, newest first.
saleSchema.index({ createdBy: 1, createdAt: -1 });
saleSchema.index({ paymentStatus: 1, createdAt: -1 });
// Overdue retailer balances (retailers list and dashboard).
saleSchema.index({ channel: 1, status: 1, dueDate: 1 }, { partialFilterExpression: { balanceDue: { $gt: 0 } } });
saleSchema.index({ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });

module.exports = mongoose.model('Sale', saleSchema, 'sales');
