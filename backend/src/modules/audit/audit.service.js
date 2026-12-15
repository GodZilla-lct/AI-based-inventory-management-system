const AuditLog = require('./auditLog.model');
const { paginate, pageMeta } = require('../../utils/pagination');

// Always pass the surrounding transaction's session so the audit row commits or rolls back with the change.
async function record(actor, { action, entity, recordId, recordRef, summary, before, after }, session) {
  const [doc] = await AuditLog.create([{
    userId: actor?._id || actor?.id,
    userName: actor?.name || 'System',
    roleKey: actor?.roleKey || 'system',
    action, entity, recordId, recordRef, summary, before, after,
  }], { session });
  return doc;
}

async function search(query) {
  const { page, limit, skip } = paginate(query, { defaultLimit: 25 });
  const filter = {};
  if (query.userId) filter.userId = query.userId;
  if (query.action) filter.action = { $regex: `^${String(query.action).replace(/[^a-z._]/gi, '')}` };
  if (query.entity) filter.entity = query.entity;
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) filter.createdAt.$gte = new Date(query.from);
    if (query.to) filter.createdAt.$lte = new Date(query.to);
  }
  const [items, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AuditLog.countDocuments(filter),
  ]);
  return { items, meta: pageMeta(page, limit, total) };
}

module.exports = { record, search };
