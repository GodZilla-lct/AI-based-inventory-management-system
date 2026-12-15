'use strict';
const { AuditLog } = require('../models');

/** Writes one audit row inside the caller's transaction. `actor` is req.user (or null for system jobs). */
async function audit(session, actor, action, entity, { summary, changes = [], locationId = null, outcome = 'success', context = {} } = {}) {
  await AuditLog.create([{
    actor: actor ? { userId: actor._id, name: actor.name, roleKey: actor.roleKey } : { userId: null, name: 'System', roleKey: 'system' },
    action, entity, summary, changes, locationId, outcome, context,
  }], { session });
}

module.exports = { audit };
