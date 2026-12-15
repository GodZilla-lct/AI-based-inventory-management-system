const mongoose = require('mongoose');
const { appendOnly } = require('../shared/plugins');

const auditLogSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  userName: String,
  roleKey: String,
  action: { type: String, required: true }, // e.g. sale.create, stock.adjust, payment.record
  entity: { type: String, required: true },
  recordId: mongoose.Schema.Types.ObjectId,
  recordRef: String, // human readable: "S-10477 · Gujrat shop"
  summary: String,
  before: mongoose.Schema.Types.Mixed,
  after: mongoose.Schema.Types.Mixed,
  ip: String,
}, { timestamps: { createdAt: true, updatedAt: false } });
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ userId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
appendOnly(auditLogSchema);

module.exports = mongoose.model('AuditLog', auditLogSchema, 'audit_logs');
