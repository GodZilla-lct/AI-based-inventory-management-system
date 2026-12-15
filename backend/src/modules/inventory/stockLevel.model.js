const mongoose = require('mongoose');

// Cached balance per variant per location. Only inventory.service changes it, always together
// with a stock_movements row in the same transaction. Never edited directly.
const stockLevelSchema = new mongoose.Schema({
  variantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Variant', required: true },
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
  locationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', required: true, index: true },
  quantity: { type: Number, required: true, default: 0, min: 0 },
  reserved: { type: Number, default: 0, min: 0 },
}, { timestamps: true });
stockLevelSchema.index({ variantId: 1, locationId: 1 }, { unique: true });

module.exports = mongoose.model('StockLevel', stockLevelSchema, 'stock_levels');
