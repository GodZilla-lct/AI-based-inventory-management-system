const mongoose = require('mongoose');
const { appendOnly } = require('../shared/plugins');

const MOVEMENT_TYPES = ['opening', 'receive', 'sale', 'sale_return', 'cancel_restore', 'adjustment_in', 'adjustment_out', 'transfer_out', 'transfer_in'];

// Append-only stock ledger. quantity is a signed delta; balanceAfter is the location balance after this row.
const stockMovementSchema = new mongoose.Schema({
  variantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Variant', required: true },
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  locationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', required: true },
  type: { type: String, enum: MOVEMENT_TYPES, required: true },
  quantity: { type: Number, required: true, validate: { validator: (v) => Number.isInteger(v) && v !== 0, message: 'quantity must be a non-zero integer' } },
  balanceAfter: { type: Number, required: true, min: 0 },
  reason: String,
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' }, // set on receive rows
  reference: { kind: { type: String, enum: ['sale', 'return', 'transfer', 'adjustment', 'receive', 'opening'] }, id: mongoose.Schema.Types.ObjectId, number: String },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: { createdAt: true, updatedAt: false } });
stockMovementSchema.index({ variantId: 1, locationId: 1, createdAt: -1 });
stockMovementSchema.index({ locationId: 1, createdAt: -1 });
stockMovementSchema.index({ createdAt: -1 });
appendOnly(stockMovementSchema);

module.exports = mongoose.model('StockMovement', stockMovementSchema, 'stock_movements');
module.exports.MOVEMENT_TYPES = MOVEMENT_TYPES;
