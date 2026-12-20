const mongoose = require('mongoose');

const stockTransferSchema = new mongoose.Schema({
  number: { type: String, required: true, unique: true },
  variantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Variant', required: true },
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  fromLocationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', required: true },
  toLocationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', required: true },
  quantity: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ['requested', 'completed', 'rejected', 'cancelled'], default: 'requested', index: true },
  note: String,
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  decidedAt: Date,
}, { timestamps: true });
// Transfers list: newest first, optionally by status.
stockTransferSchema.index({ createdAt: -1 });
stockTransferSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('StockTransfer', stockTransferSchema, 'stock_transfers');
