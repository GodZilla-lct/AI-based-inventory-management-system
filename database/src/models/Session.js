'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId } = require('./plugins/common');

/**
 * sessions: one row per refresh token (stored as a SHA-256 hash, never the raw token).
 * Rotation: on refresh, the old row gets revokedAt + replacedBy; reuse of a revoked token
 * revokes the whole family (token theft detection). TTL index removes expired rows.
 */
const SessionSchema = new Schema({
  userId: { type: ObjectId, ref: 'User', required: true },
  tokenHash: { type: String, required: true },
  familyId: { type: String, required: true },
  client: { type: String, enum: ['web', 'mobile'], required: true },
  userAgent: String,
  ip: String,
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date, default: null },
  replacedBy: { type: ObjectId, default: null },
}, { collection: 'sessions', timestamps: { createdAt: true, updatedAt: false } });

SessionSchema.index({ tokenHash: 1 }, { unique: true });
SessionSchema.index({ userId: 1, revokedAt: 1 });
SessionSchema.index({ familyId: 1 });
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = model('Session', SessionSchema);
