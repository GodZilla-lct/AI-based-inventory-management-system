'use strict';
const { Schema, model } = require('mongoose');
const { auditFields, cleanJSON } = require('./plugins/common');
const { DATA_SCOPES } = require('../config/enums');
const { ALL_PERMISSIONS } = require('../config/permissions');

/** roles: RBAC roles stored as data. Each role maps to PBAC permission strings and an ABAC data scope. */
const RoleSchema = new Schema({
  key: { type: String, required: true, trim: true, lowercase: true, match: /^[a-z][a-z0-9_]{1,40}$/ },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  description: { type: String, trim: true, maxlength: 300 },
  permissions: {
    type: [String],
    default: [],
    validate: {
      validator: (arr) => arr.every((p) => ALL_PERMISSIONS.includes(p)) && new Set(arr).size === arr.length,
      message: 'permissions contain an unknown or duplicate permission string',
    },
  },
  dataScope: { type: String, enum: DATA_SCOPES, required: true },
  isSystem: { type: Boolean, default: false }, // built-in roles cannot be deleted
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, { collection: 'roles' });

auditFields(RoleSchema);
cleanJSON(RoleSchema);
RoleSchema.index({ key: 1 }, { unique: true });

module.exports = model('Role', RoleSchema);
