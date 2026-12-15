const mongoose = require('mongoose');

// One document per refresh token (stored hashed). Rotated on every refresh; revoked on logout.
const sessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  client: { type: String, enum: ['web', 'mobile'], default: 'web' },
  userAgent: String,
  expiresAt: { type: Date, required: true },
  revokedAt: Date,
}, { timestamps: true });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Session', sessionSchema, 'sessions');
