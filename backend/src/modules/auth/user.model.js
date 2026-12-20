const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  roleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Role', required: true },
  roleKey: { type: String, required: true, index: true },
  locationIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Location' }],
  retailerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Retailer' },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  phone: String,
  failedLoginCount: { type: Number, default: 0 },
  lockedUntil: Date,
  passwordChangedAt: Date, // access tokens issued before this are refused
  lastLoginAt: Date,
  deviceTokens: { type: [String], default: [] },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema, 'users');
