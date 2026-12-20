const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, unique: true, uppercase: true, trim: true }, // SKU prefix, e.g. LK-PR
  description: String,
  brand: { type: String, default: 'StockSense' },
  categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category' },
  gender: { type: String, enum: ['men', 'women', 'kids', 'unisex'], required: true },
  season: String, // e.g. "Winter 26", "Summer 26", "All season"
  attributes: { fabric: String, fit: String },
  launchedAt: Date,
  imageUrl: String,
  status: { type: String, enum: ['draft', 'active', 'archived'], default: 'active' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
productSchema.index({ name: 'text', code: 'text' });
productSchema.index({ gender: 1, status: 1 });
// Product list: filtered by status (and often category), sorted newest launch first then by name.
productSchema.index({ status: 1, launchedAt: -1, name: 1 });
productSchema.index({ categoryId: 1, status: 1 });

module.exports = mongoose.model('Product', productSchema, 'products');
