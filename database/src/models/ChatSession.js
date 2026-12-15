'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, cleanJSON } = require('./plugins/common');

/** chat_sessions (Phase 2): one conversation with the assistant. Owned by one user; nobody else can read it. */
const ChatSessionSchema = new Schema({
  userId: { type: ObjectId, ref: 'User', required: true },
  title: { type: String, maxlength: 120, default: 'New chat' },
  client: { type: String, enum: ['web', 'mobile'], default: 'mobile' },
  model: String, // qwen2.5:7b
  messageCount: { type: Number, default: 0 },
  lastMessageAt: { type: Date, default: Date.now },
  status: { type: String, enum: ['open', 'archived'], default: 'open' },
  expiresAt: { type: Date, default: () => new Date(Date.now() + 180 * 864e5) },
}, { collection: 'chat_sessions', timestamps: true });

cleanJSON(ChatSessionSchema);
ChatSessionSchema.index({ userId: 1, lastMessageAt: -1 });
ChatSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = model('ChatSession', ChatSessionSchema);
