'use strict';
const { Schema, model } = require('mongoose');
const { auditFields, cleanJSON } = require('./plugins/common');

/** suppliers (optional, later): fabric mills, stitching units, trims vendors. */
const SupplierSchema = new Schema({
  code: { type: String, required: true, uppercase: true, match: /^SUP-\d{3,6}$/ },
  name: { type: String, required: true, trim: true },
  contactPerson: String,
  phone: String,
  email: { type: String, lowercase: true },
  city: String,
  supplies: { type: [String], default: [] }, // fabric, stitching, trims, packaging
  paymentTermsDays: { type: Number, min: 0, default: 30 },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, { collection: 'suppliers' });

auditFields(SupplierSchema);
cleanJSON(SupplierSchema);
SupplierSchema.index({ code: 1 }, { unique: true });
SupplierSchema.index({ name: 1 });

module.exports = model('Supplier', SupplierSchema);
