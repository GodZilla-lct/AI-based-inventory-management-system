const mongoose = require('mongoose');

const roleSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, trim: true },
  name: { type: String, required: true, trim: true },
  description: String,
  permissions: { type: [String], default: [] },
  dataScope: { type: String, enum: ['all', 'assigned_locations', 'own_retailer'], default: 'assigned_locations' },
  isSystem: { type: Boolean, default: false },
}, { timestamps: true });

module.exports = mongoose.model('Role', roleSchema, 'roles');
