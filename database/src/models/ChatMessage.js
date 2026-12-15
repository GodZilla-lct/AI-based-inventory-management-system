'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, cleanJSON } = require('./plugins/common');
const { CHAT_ROLES } = require('../config/enums');

/**
 * chat_messages (Phase 2): chatbot history and evaluation data.
 * tool rows record which fixed function the model chose (get_stock, get_order_status,
 * get_product_details), the arguments, and whether Node allowed or denied it, so permission
 * behaviour and answer quality can be measured (NFR-15). Raw API data is not stored, only a summary.
 */
const ChatMessageSchema = new Schema({
  sessionId: { type: ObjectId, ref: 'ChatSession', required: true },
  userId: { type: ObjectId, ref: 'User', required: true },
  role: { type: String, enum: CHAT_ROLES, required: true },
  content: { type: String, maxlength: 8000, default: '' },
  toolCall: {
    name: { type: String, enum: ['get_stock', 'get_order_status', 'get_product_details', 'get_dispatch_status', 'get_trending', null], default: null },
    args: Schema.Types.Mixed,
    outcome: { type: String, enum: ['ok', 'denied', 'not_found', 'error', 'needs_clarification', null], default: null },
    resultSummary: String,
  },
  sources: [{ _id: false, kind: String, ref: String, dataAsOf: Date }], // "Source: stock levels · as of 6:24 PM"
  uncertain: { type: Boolean, default: false },
  latencyMs: Number,
  tokens: { prompt: Number, completion: Number },
  feedback: { type: String, enum: ['up', 'down', null], default: null },
  expiresAt: { type: Date, default: () => new Date(Date.now() + 180 * 864e5) },
}, { collection: 'chat_messages', timestamps: { createdAt: true, updatedAt: false } });

cleanJSON(ChatMessageSchema);
ChatMessageSchema.index({ sessionId: 1, createdAt: 1 });
ChatMessageSchema.index({ userId: 1, createdAt: -1 });
ChatMessageSchema.index({ 'toolCall.name': 1, 'toolCall.outcome': 1 }, { partialFilterExpression: { role: 'tool' } });
ChatMessageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = model('ChatMessage', ChatMessageSchema);
