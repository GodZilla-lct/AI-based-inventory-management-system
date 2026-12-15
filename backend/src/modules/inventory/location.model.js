const mongoose = require('mongoose');
const locationSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true, trim: true },
  code: { type: String, required: true, unique: true, uppercase: true },
  type: { type: String, enum: ['warehouse', 'shop'], required: true },
  city: String,
  address: String,
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, { timestamps: true });
module.exports = mongoose.model('Location', locationSchema, 'locations');
