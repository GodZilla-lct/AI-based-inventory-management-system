const mongoose = require('mongoose');
const { retention } = require('../../config/env');

// One conversation with the assistant. Owned by one user; nobody else can read it.
const chatSessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, maxlength: 120, default: 'New chat' },
  client: { type: String, enum: ['web', 'mobile'], default: 'web' },
  messageCount: { type: Number, default: 0 },
  lastMessageAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, default: () => new Date(Date.now() + retention.chatDays * 864e5) }, // CHAT_RETENTION_DAYS, then MongoDB deletes it
}, { timestamps: true });
chatSessionSchema.index({ userId: 1, lastMessageAt: -1 });
chatSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('ChatSession', chatSessionSchema, 'chat_sessions');
