'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, immutable, cleanJSON } = require('./plugins/common');

/**
 * audit_logs: append-only. Written in the same transaction as the change it describes.
 * action uses "<entity>.<verb>": sale.create, payment.record, payment.confirm, stock.adjust,
 * stock.transfer_dispatch, receipt.issue, receipt.verify, user.deactivate, role.update, auth.login_failed...
 * `changes` holds only the changed fields (before/after), never password hashes or tokens.
 * No update/delete route exists, the ODM blocks it, and the app's DB role has insert+find only.
 */
const AuditLogSchema = new Schema({
  at: { type: Date, default: Date.now, immutable: true },
  actor: {
    userId: { type: ObjectId, ref: 'User', default: null }, // null = system / cron
    name: { type: String, required: true },                  // snapshot: "Usman" or "System"
    roleKey: { type: String, default: 'system' },
  },
  action: { type: String, required: true, match: /^[a-z_]+\.[a-z_]+$/ },
  entity: {
    kind: { type: String, required: true },   // sale, payment, variant, stock_level, user...
    id: { type: ObjectId, default: null },
    number: { type: String, default: null },  // human reference shown in the audit screen
  },
  locationId: { type: ObjectId, ref: 'Location', default: null },
  summary: { type: String, maxlength: 300 },  // "S-10477 · Gujrat shop · PKR 6,980 · receipt R-00921 signed"
  changes: { type: [{ field: String, before: Schema.Types.Mixed, after: Schema.Types.Mixed, _id: false }], default: [] },
  outcome: { type: String, enum: ['success', 'denied', 'failed'], default: 'success' },
  context: { requestId: String, ip: String, userAgent: String, client: { type: String, enum: ['web', 'mobile', 'system', 'ai'] } },
}, { collection: 'audit_logs', versionKey: false });

immutable(AuditLogSchema, { name: 'audit_logs' });
cleanJSON(AuditLogSchema);

AuditLogSchema.index({ at: -1 });
AuditLogSchema.index({ 'actor.userId': 1, at: -1 });
AuditLogSchema.index({ action: 1, at: -1 });
AuditLogSchema.index({ 'entity.kind': 1, 'entity.id': 1, at: -1 });  // history of one record
AuditLogSchema.index({ locationId: 1, at: -1 });

module.exports = model('AuditLog', AuditLogSchema);
