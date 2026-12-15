'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, cleanJSON } = require('./plugins/common');
const { NOTIFICATION_TYPES, SEVERITIES } = require('../config/enums');

/**
 * notifications: in-app alerts (push via FCM is a delivery channel on top).
 * One document per recipient user, so read state is per person. The service fans out to the
 * users of a role + location. `dedupeKey` stops alert spam: e.g. low_stock:<variant>:<location>:<yyyy-mm-dd>
 * can be inserted only once per recipient per day.
 */
const NotificationSchema = new Schema({
  userId: { type: ObjectId, ref: 'User', required: true },
  type: { type: String, enum: NOTIFICATION_TYPES, required: true },
  severity: { type: String, enum: SEVERITIES, default: 'info' },
  title: { type: String, required: true, maxlength: 120 },
  body: { type: String, maxlength: 500 },
  entity: { kind: String, id: ObjectId, number: String }, // deep link target
  locationId: { type: ObjectId, ref: 'Location', default: null },
  dedupeKey: { type: String, default: null },
  readAt: { type: Date, default: null },
  push: {
    status: { type: String, enum: ['not_sent', 'sent', 'failed', 'skipped'], default: 'not_sent' },
    sentAt: Date,
    error: String,
  },
  expiresAt: { type: Date, default: () => new Date(Date.now() + 90 * 864e5) }, // kept 90 days
}, { collection: 'notifications', timestamps: true });

cleanJSON(NotificationSchema);

NotificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });  // bell icon: unread first
NotificationSchema.index({ userId: 1, dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
NotificationSchema.index({ 'push.status': 1, createdAt: 1 }, { partialFilterExpression: { 'push.status': 'not_sent' } });
NotificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = model('Notification', NotificationSchema);
