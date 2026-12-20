const mongoose = require('mongoose');

// Addressed to a single user, or to a role (optionally limited to one location).
const notificationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  roleKeys: { type: [String], index: true },
  locationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location' },
  type: { type: String, enum: ['low_stock', 'out_of_stock', 'transfer', 'payment', 'credit', 'system'], required: true },
  severity: { type: String, enum: ['info', 'warning', 'critical'], default: 'info' },
  title: { type: String, required: true },
  message: String,
  link: String,
  dedupeKey: { type: String, index: true },
  readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  resolvedAt: Date,
}, { timestamps: true });
notificationSchema.index({ createdAt: -1 });
// Bell and dashboard: open alerts for a role, newest first; and the one open alert per dedupe key.
notificationSchema.index({ roleKeys: 1, resolvedAt: 1, createdAt: -1 });
notificationSchema.index({ dedupeKey: 1, resolvedAt: 1 });

module.exports = mongoose.model('Notification', notificationSchema, 'notifications');
