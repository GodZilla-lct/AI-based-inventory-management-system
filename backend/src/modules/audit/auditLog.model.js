const mongoose = require('mongoose');
const { appendOnly } = require('../shared/plugins');
const { retention } = require('../../config/env');

// Retention: sign-in rows are kept AUDIT_SECURITY_RETENTION_DAYS (1 year), every other row AUDIT_RETENTION_DAYS
// (6 years, as long as the sales and payments they describe must be kept). MongoDB's TTL monitor deletes a row
// once expiresAt passes, so nothing in the app ever has to update or delete this append-only collection.
const isSecurityAction = (action) => /^(auth|session)\./.test(String(action || ''));
const retentionDays = (action) => (isSecurityAction(action) ? retention.auditSecurityDays : retention.auditDays);
const expiryFor = (action, from = new Date()) => new Date(new Date(from).getTime() + retentionDays(action) * 864e5);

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
  expiresAt: Date,
}, { timestamps: { createdAt: true, updatedAt: false } });
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ userId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ entity: 1, createdAt: -1 });
auditLogSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
// Set on every insert path (create and insertMany both validate), from the row's own date when it has one.
auditLogSchema.pre('validate', function setExpiry() {
  if (!this.expiresAt) this.expiresAt = expiryFor(this.action, this.createdAt || new Date());
});
appendOnly(auditLogSchema);

const AuditLog = mongoose.model('AuditLog', auditLogSchema, 'audit_logs');
AuditLog.expiryFor = expiryFor;
AuditLog.isSecurityAction = isSecurityAction;
module.exports = AuditLog;
