'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, cleanJSON } = require('./plugins/common');

/**
 * stock_levels: cached balance per (variant, location). NEVER written directly by a route.
 * Only inventory.service.applyMovement() changes `quantity`, with a conditional update
 * ({ quantity: { $gte: n } }) inside the same transaction that inserts the stock_movements row.
 * The nightly reconcile job compares it to SUM(stock_movements.quantity).
 */
const StockLevelSchema = new Schema({
  variantId: { type: ObjectId, ref: 'Variant', required: true },
  locationId: { type: ObjectId, ref: 'Location', required: true },
  productId: { type: ObjectId, ref: 'Product', required: true }, // denormalised for dashboard aggregations
  quantity: { type: Number, required: true, min: [0, 'stock cannot go negative'], default: 0, validate: Number.isSafeInteger },
  // held for retailer portal orders awaiting approval (future); available = quantity - reserved
  reserved: { type: Number, min: 0, default: 0, validate: Number.isSafeInteger },
  minStock: { type: Number, min: 0, default: null }, // per-location override of variants.minStock
  isLow: { type: Boolean, default: false },          // quantity <= effective minStock, kept in sync by the service
  lastMovementId: { type: ObjectId, ref: 'StockMovement', default: null },
  lastMovementAt: { type: Date, default: null },
  lastCountedAt: { type: Date, default: null },
}, { collection: 'stock_levels', timestamps: true });

cleanJSON(StockLevelSchema);
StockLevelSchema.path('reserved').validate(function notMoreThanOnHand(v) { return v <= this.quantity; }, 'reserved cannot exceed quantity');

StockLevelSchema.index({ variantId: 1, locationId: 1 }, { unique: true });
StockLevelSchema.index({ locationId: 1, isLow: 1 });           // "only low or out of stock" filter
StockLevelSchema.index({ locationId: 1, productId: 1 });
StockLevelSchema.index({ productId: 1 });

module.exports = model('StockLevel', StockLevelSchema);
