const mongoose = require('mongoose');
const categorySchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true, trim: true },
  gender: { type: String, enum: ['men', 'women', 'kids', 'unisex'], default: 'unisex' },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, { timestamps: true });
module.exports = mongoose.model('Category', categorySchema, 'categories');
