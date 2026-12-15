'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, auditFields, cleanJSON } = require('./plugins/common');
const { GENDERS, SEASONS, PRODUCT_STATUS } = require('../config/enums');

/**
 * products: the parent style (e.g. "Lawn Kurta, Printed"). Price, stock and alerts live on variants.
 * Products are archived, never deleted, because ledger rows and sales reference their variants.
 */
const ProductSchema = new Schema({
  styleCode: { type: String, required: true, uppercase: true, trim: true, match: /^[A-Z0-9]{2,6}-[A-Z0-9]{2,6}$/ }, // LK-PR
  name: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, trim: true, maxlength: 2000 },
  brand: { type: String, trim: true, default: 'House brand' },
  categoryId: { type: ObjectId, ref: 'Category', required: true },
  gender: { type: String, enum: GENDERS, required: true },
  season: { type: String, enum: SEASONS, default: 'all_season' },
  collectionName: { type: String, trim: true }, // "Winter 26"
  attributes: {
    fabric: { type: String, trim: true },
    fit: { type: String, trim: true },
    pattern: { type: String, trim: true },
    sleeve: { type: String, trim: true },
  },
  tags: { type: [String], default: [] },
  // option lists shown in the variant grid; each variant's size/color must be in these lists
  sizeOptions: { type: [String], default: [] },
  colorOptions: { type: [{ name: { type: String, required: true }, hex: { type: String, match: /^#[0-9A-Fa-f]{6}$/ } }], default: [] },
  imageUrls: { type: [String], default: [] },
  defaultMinStock: { type: Number, min: 0, default: 10 },
  launchedAt: { type: Date, default: null }, // "latest vs older" for the future retailer catalogue
  status: { type: String, enum: PRODUCT_STATUS, default: 'draft' },
  variantCount: { type: Number, default: 0, min: 0 }, // maintained by the catalogue service
}, { collection: 'products' });

auditFields(ProductSchema);
cleanJSON(ProductSchema);

ProductSchema.index({ styleCode: 1 }, { unique: true });
ProductSchema.index({ categoryId: 1, gender: 1, status: 1 });
ProductSchema.index({ season: 1, status: 1 });
ProductSchema.index({ launchedAt: -1 });
ProductSchema.index({ name: 'text', description: 'text', tags: 'text', styleCode: 'text' }, { name: 'product_search', weights: { name: 10, styleCode: 8, tags: 4, description: 1 } });

module.exports = model('Product', ProductSchema);
