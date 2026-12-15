'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, money, auditFields, cleanJSON } = require('./plugins/common');
const { VARIANT_STATUS } = require('../config/enums');

/**
 * variants: one sellable SKU = product + size + colour. Prices are integer paisa.
 * costPrice is hidden from users without `variant:read_cost` (enforced in the API projection).
 */
const VariantSchema = new Schema({
  productId: { type: ObjectId, ref: 'Product', required: true },
  sku: { type: String, required: true, uppercase: true, trim: true, match: /^[A-Z0-9-]{4,40}$/ }, // LK-PR-M-IND
  barcode: { type: String, trim: true },
  size: { type: String, required: true, trim: true },
  color: {
    name: { type: String, required: true, trim: true },
    code: { type: String, uppercase: true, trim: true }, // IND
    hex: { type: String, match: /^#[0-9A-Fa-f]{6}$/ },
  },
  sellingPrice: money(),   // shop price
  wholesalePrice: money(), // retailer price
  costPrice: money(),
  minStock: { type: Number, min: 0, default: 10 }, // low-stock threshold per location (overridable on stock_levels)
  reorderQty: { type: Number, min: 0, default: 0 },
  status: { type: String, enum: VARIANT_STATUS, default: 'active' },
  // denormalised for search and receipts
  productName: { type: String, required: true },
  styleCode: { type: String, required: true },
}, { collection: 'variants' });

auditFields(VariantSchema);
cleanJSON(VariantSchema);

VariantSchema.pre('validate', function priceOrder() {
  if (this.costPrice > this.wholesalePrice) this.invalidate('wholesalePrice', 'wholesale price is below cost price');
  if (this.wholesalePrice > this.sellingPrice) this.invalidate('sellingPrice', 'selling price is below wholesale price');
});

VariantSchema.index({ sku: 1 }, { unique: true });
VariantSchema.index({ productId: 1, size: 1, 'color.name': 1 }, { unique: true });
VariantSchema.index({ barcode: 1 }, { unique: true, partialFilterExpression: { barcode: { $type: 'string' } } });
VariantSchema.index({ productId: 1, status: 1 });

module.exports = model('Variant', VariantSchema);
