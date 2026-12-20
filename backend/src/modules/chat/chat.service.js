const ApiError = require('../../utils/ApiError');
const { retention } = require('../../config/env');
const aiGateway = require('../../integrations/aiGateway');
const ChatSession = require('./chatSession.model');
const ChatMessage = require('./chatMessage.model');

const HISTORY_TURNS = 10;
const OFFLINE_REPLY = 'The assistant is offline right now. You can still check stock on the Stock screen.';

// Keeps stored results small: the log needs the numbers, not thousands of rows.
const clip = (value, max = 8000) => {
  const s = JSON.stringify(value ?? null);
  return s.length <= max ? value : { truncated: true, preview: s.slice(0, max) };
};

async function ownSession(user, sessionId) {
  const s = await ChatSession.findOne({ _id: sessionId, userId: user._id });
  if (!s) throw ApiError.notFound('Chat');
  return s;
}

async function ask(user, { message, sessionId, client = 'web' }) {
  const session = sessionId ? await ownSession(user, sessionId)
    : await ChatSession.create({ userId: user._id, client, title: message.slice(0, 80) });
  const past = await ChatMessage.find({ sessionId: session._id }).sort({ createdAt: -1 }).limit(HISTORY_TURNS).lean();
  const history = past.reverse().map((m) => ({ role: m.role, text: m.content, ...(m.template ? { template: m.template, params: m.params } : {}) }));

  await ChatMessage.create({ sessionId: session._id, userId: user._id, roleKey: user.roleKey, role: 'user', content: message });
  const started = Date.now();
  let turn; let available = true;
  try {
    turn = await aiGateway.chat(user, { message, history });
  } catch (err) {
    if (!(err instanceof aiGateway.AiUnavailable)) throw err;
    available = false;
    turn = { reply: OFFLINE_REPLY, outcome: 'error', trace: { error: err.message } };
  }
  const saved = await ChatMessage.create({
    sessionId: session._id, userId: user._id, roleKey: user.roleKey, role: 'assistant', content: turn.reply, available,
    template: turn.template, params: turn.params, pickedBy: turn.picked_by, outcome: turn.outcome,
    query: clip(turn.trace?.query), result: clip(turn.data), sources: turn.sources || [], grounded: turn.grounded,
    answeredBy: turn.answered_by, ungroundedNumbers: turn.trace?.ungrounded_numbers || [],
    latencyMs: Date.now() - started, llmMs: turn.trace?.llm_ms,
  });
  await ChatSession.updateOne({ _id: session._id }, { $inc: { messageCount: 2 }, $set: { lastMessageAt: new Date(), expiresAt: new Date(Date.now() + retention.chatDays * 864e5) } }); // a chat in use is kept as long as its newest message
  return {
    sessionId: session._id, messageId: saved._id, available, reply: turn.reply, template: turn.template,
    outcome: turn.outcome, grounded: turn.grounded, answeredBy: turn.answered_by, sources: turn.sources || [], data: turn.data,
    query: turn.trace?.query,
  };
}

const listSessions = (user) => ChatSession.find({ userId: user._id }).sort({ lastMessageAt: -1 }).limit(30).lean();

async function messages(user, sessionId) {
  await ownSession(user, sessionId);
  return ChatMessage.find({ sessionId }).sort({ createdAt: 1 })
    .select('role content template outcome grounded answeredBy sources available feedback createdAt').lean();
}

async function setFeedback(user, messageId, feedback) {
  const r = await ChatMessage.updateOne({ _id: messageId, userId: user._id, role: 'assistant' }, { $set: { feedback } });
  if (!r.matchedCount) throw ApiError.notFound('Message');
}

/** Assistant log for checking answers (audit:read). */
async function logs({ page = 1, limit = 50, template, grounded }) {
  const filter = { role: 'assistant' };
  if (template) filter.template = template;
  if (grounded !== undefined) filter.grounded = grounded;
  const rows = await ChatMessage.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean();
  const questions = await ChatMessage.find({ role: 'user', sessionId: { $in: rows.map((r) => r.sessionId) } })
    .select('sessionId content createdAt').lean();
  // The question for each answer is the latest user message in the same chat before it.
  const withQ = rows.map((r) => {
    const q = questions.filter((u) => String(u.sessionId) === String(r.sessionId) && u.createdAt <= r.createdAt)
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    return { ...r, question: q?.content };
  });
  const [total, stats] = await Promise.all([
    ChatMessage.countDocuments(filter),
    ChatMessage.aggregate([{ $match: { role: 'assistant' } }, { $group: {
      _id: null, answers: { $sum: 1 }, grounded: { $sum: { $cond: ['$grounded', 1, 0] } },
      byLlm: { $sum: { $cond: [{ $and: [{ $ne: ['$answeredBy', 'template'] }, { $ne: ['$answeredBy', null] }] }, 1, 0] } },
      denied: { $sum: { $cond: [{ $eq: ['$outcome', 'denied'] }, 1, 0] } },
      avgLatencyMs: { $avg: '$latencyMs' }, up: { $sum: { $cond: [{ $eq: ['$feedback', 'up'] }, 1, 0] } },
      down: { $sum: { $cond: [{ $eq: ['$feedback', 'down'] }, 1, 0] } },
    } }]),
  ]);
  return { rows: withQ, total, stats: stats[0] || null };
}

module.exports = { ask, listSessions, messages, setFeedback, logs, OFFLINE_REPLY };
