const mongoose = require('mongoose');

const int = { type: Number, required: true, min: 0, validate: { validator: Number.isInteger, message: '{PATH} must be integer paisa' } };

const variantSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
  sku: { type: String, required: true, unique: true, uppercase: true, trim: true },
  size: { type: String, required: true, trim: true },
  color: { type: String, required: true, trim: true },
  sellingPrice: int, // paisa
  wholesalePrice: int, // paisa
  costPrice: int, // paisa, hidden from roles without product:view_cost
  minStock: { type: Number, default: 10, min: 0 },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, { timestamps: true });
variantSchema.index({ productId: 1, size: 1, color: 1 }, { unique: true });

module.exports = mongoose.model('Variant', variantSchema, 'variants');
