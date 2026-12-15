const mongoose = require('mongoose');

// Factories and fabric suppliers the brand buys from. Stock receipts can name one.
const supplierSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, match: /^SUP-\d{3,6}$/ },
  name: { type: String, required: true, trim: true },
  contactPerson: String,
  phone: String,
  email: { type: String, lowercase: true, trim: true },
  city: String,
  supplies: [String], // e.g. "Denim", "Knitwear"
  paymentTermsDays: { type: Number, default: 30, min: 0 },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, { timestamps: true });
supplierSchema.index({ name: 1 });

module.exports = mongoose.model('Supplier', supplierSchema, 'suppliers');
