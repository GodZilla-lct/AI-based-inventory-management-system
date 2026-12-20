const jwt = require('jsonwebtoken');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const User = require('../modules/auth/user.model');
const Role = require('../modules/auth/role.model');

// Small in-memory cache so role permission edits apply within seconds without a DB hit per request.
const roleCache = new Map();
const ROLE_TTL_MS = 10_000;
async function loadRole(key) {
  const hit = roleCache.get(key);
  if (hit && hit.at > Date.now() - ROLE_TTL_MS) return hit.role;
  const role = await Role.findOne({ key }).lean();
  roleCache.set(key, { role, at: Date.now() });
  return role;
}
const clearRoleCache = () => roleCache.clear();

// Verifies the access token and attaches req.user = { id, name, roleKey, permissions, dataScope, locationIds, retailerId }.
async function authenticate(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(ApiError.unauthorized());
  let payload;
  try {
    payload = jwt.verify(token, env.jwtAccessSecret);
  } catch {
    return next(ApiError.unauthorized('Your session expired. Please sign in again.'));
  }
  const user = await User.findById(payload.sub).lean();
  if (!user || user.status !== 'active') return next(ApiError.unauthorized('This account is not active.'));
  if (user.passwordChangedAt && payload.iat < Math.floor(new Date(user.passwordChangedAt).getTime() / 1000)) {
    return next(ApiError.unauthorized('Your password was changed. Please sign in again.'));
  }
  const role = await loadRole(user.roleKey);
  if (!role) return next(ApiError.forbidden('Your role no longer exists.'));
  req.user = {
    id: String(user._id),
    _id: user._id,
    name: user.name,
    email: user.email,
    roleKey: user.roleKey,
    roleName: role.name,
    permissions: new Set(role.permissions),
    dataScope: role.dataScope,
    locationIds: (user.locationIds || []).map(String),
    retailerId: user.retailerId ? String(user.retailerId) : null,
  };
  return next();
}

// PBAC: every endpoint declares exactly one permission string.
const requirePermission = (permission) => (req, _res, next) => {
  if (!req.user) return next(ApiError.unauthorized());
  if (!req.user.permissions.has(permission)) return next(ApiError.forbidden());
  return next();
};

module.exports = { authenticate, requirePermission, clearRoleCache };
