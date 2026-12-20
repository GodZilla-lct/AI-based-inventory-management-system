const mongoose = require('mongoose');
const { retention } = require('../../config/env');

// Chat history, kept on the server (the client never sends history), and the assistant log:
// each assistant row stores the template it ran, its parameters, the exact query, the data it
// returned, whether the answer passed the grounding check, and timings. This is the material
// for checking answers and for the FYP report (GET /chat/logs, CSV export).
const chatMessageSchema = new mongoose.Schema({
  sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ChatSession', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  roleKey: String,
  role: { type: String, enum: ['user', 'assistant'], required: true },
  content: { type: String, maxlength: 8000, default: '' },
  available: { type: Boolean, default: true },
  template: String,
  params: mongoose.Schema.Types.Mixed,
  pickedBy: String, // rule | llm | follow_up | fallback
  outcome: String, // ok | denied | not_found | needs_clarification | error
  query: mongoose.Schema.Types.Mixed,
  result: mongoose.Schema.Types.Mixed,
  sources: [{ _id: false, kind: String, as_of: String }],
  grounded: Boolean,
  answeredBy: String, // the Ollama model name, or "template"
  ungroundedNumbers: [String],
  latencyMs: Number,
  llmMs: Number,
  feedback: { type: String, enum: ['up', 'down', null], default: null },
  expiresAt: { type: Date, default: () => new Date(Date.now() + retention.chatDays * 864e5) }, // CHAT_RETENTION_DAYS, then MongoDB deletes it
}, { timestamps: { createdAt: true, updatedAt: false } });
chatMessageSchema.index({ sessionId: 1, createdAt: 1 });
chatMessageSchema.index({ userId: 1, createdAt: -1 });
chatMessageSchema.index({ role: 1, createdAt: -1 });
chatMessageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('ChatMessage', chatMessageSchema, 'chat_messages');
