const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const ApiError = require('../../utils/ApiError');
const { runInTransaction } = require('../../utils/transaction');
const User = require('./user.model');
const Role = require('./role.model');
const Session = require('./session.model');
const Location = require('../inventory/location.model');
const Retailer = require('../parties/retailer.model');
const audit = require('../audit/audit.service');

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

const signAccess = (user) => jwt.sign({ sub: String(user._id), role: user.roleKey }, env.jwtAccessSecret, { expiresIn: env.accessTokenTtl });

async function issueSession(user, client, userAgent) {
  const refreshToken = crypto.randomBytes(48).toString('base64url');
  await Session.create({
    userId: user._id, tokenHash: hashToken(refreshToken), client, userAgent: (userAgent || '').slice(0, 200),
    expiresAt: new Date(Date.now() + env.refreshTokenTtlDays * 864e5),
  });
  return { accessToken: signAccess(user), refreshToken };
}

async function profile(userId) {
  const user = await User.findById(userId).lean();
  if (!user) throw ApiError.unauthorized();
  const role = await Role.findOne({ key: user.roleKey }).lean();
  const locations = await Location.find({ _id: { $in: user.locationIds || [] } }).select('name type code').lean();
  const retailer = user.retailerId ? await Retailer.findById(user.retailerId).select('name city').lean() : null;
  return {
    _id: user._id, name: user.name, email: user.email, roleKey: user.roleKey, roleName: role?.name,
    permissions: role?.permissions || [], dataScope: role?.dataScope, locations, retailer,
  };
}

async function login({ email, password, client }, meta) {
  const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');
  const generic = ApiError.unauthorized('Email or password is wrong.');
  if (!user) throw generic;
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    const mins = Math.ceil((user.lockedUntil - Date.now()) / 60000);
    throw new ApiError(423, 'ACCOUNT_LOCKED', `Too many wrong tries. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
  }
  if (user.status !== 'active') throw ApiError.unauthorized('This account has been deactivated. Ask your admin.');
  const okPw = await bcrypt.compare(password, user.passwordHash);
  if (!okPw) {
    user.failedLoginCount += 1;
    const left = MAX_FAILED - user.failedLoginCount;
    if (left <= 0) {
      user.lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60000);
      user.failedLoginCount = 0;
      await user.save();
      throw new ApiError(423, 'ACCOUNT_LOCKED', `Too many wrong tries. Try again in ${LOCK_MINUTES} minutes.`);
    }
    await user.save();
    throw new ApiError(401, 'INVALID_CREDENTIALS', `Email or password is wrong. ${left} ${left === 1 ? 'try' : 'tries'} left before a ${LOCK_MINUTES}-minute lock.`, { triesLeft: left });
  }
  user.failedLoginCount = 0;
  user.lockedUntil = undefined;
  user.lastLoginAt = new Date();
  await user.save();
  const tokens = await issueSession(user, client, meta.userAgent);
  await runInTransaction((s) => audit.record(user, { action: 'auth.login', entity: 'users', recordId: user._id, recordRef: user.email, summary: client }, s));
  return { ...tokens, user: await profile(user._id) };
}

// Refresh-token rotation: the old token is revoked and a new pair is issued.
async function refresh(refreshToken) {
  if (!refreshToken) throw ApiError.unauthorized();
  const session = await Session.findOneAndUpdate(
    { tokenHash: hashToken(refreshToken), revokedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { revokedAt: new Date() } },
  );
  if (!session) throw ApiError.unauthorized('Your session expired. Please sign in again.');
  const user = await User.findById(session.userId);
  if (!user || user.status !== 'active') throw ApiError.unauthorized('This account is not active.');
  const tokens = await issueSession(user, session.client, session.userAgent);
  return { ...tokens, user: await profile(user._id) };
}

async function logout(refreshToken) {
  if (refreshToken) await Session.updateOne({ tokenHash: hashToken(refreshToken) }, { $set: { revokedAt: new Date() } });
}

// ---------- users ----------
const publicUser = (u) => ({
  _id: u._id, name: u.name, email: u.email, roleKey: u.roleKey, status: u.status, phone: u.phone,
  locationIds: u.locationIds, retailerId: u.retailerId, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt,
});

async function listUsers() {
  const users = await User.find().sort({ status: 1, name: 1 }).populate('locationIds', 'name').populate('retailerId', 'name').lean();
  return users.map((u) => ({ ...publicUser(u), locations: (u.locationIds || []).map((l) => l.name), retailerName: u.retailerId?.name }));
}

async function createUser(actor, body) {
  const role = await Role.findOne({ key: body.roleKey });
  if (!role) throw ApiError.badRequest('UNKNOWN_ROLE', 'Pick a valid role.');
  if (role.dataScope === 'assigned_locations' && !body.locationIds?.length) throw ApiError.badRequest('LOCATION_REQUIRED', 'Shop staff need at least one shop.');
  if (role.dataScope === 'own_retailer' && !body.retailerId) throw ApiError.badRequest('RETAILER_REQUIRED', 'Pick the retailer this login belongs to.');
  const passwordHash = await bcrypt.hash(body.password, 10);
  return runInTransaction(async (s) => {
    const [u] = await User.create([{ ...body, password: undefined, passwordHash, roleId: role._id, createdBy: actor._id }], { session: s });
    if (body.retailerId) await Retailer.updateOne({ _id: body.retailerId }, { $set: { userId: u._id } }, { session: s });
    await audit.record(actor, { action: 'user.create', entity: 'users', recordId: u._id, recordRef: `${u.name} · ${role.name}` }, s);
    return publicUser(u);
  });
}

async function updateUser(actor, id, body) {
  const update = { ...body };
  if (body.roleKey) {
    const role = await Role.findOne({ key: body.roleKey });
    if (!role) throw ApiError.badRequest('UNKNOWN_ROLE', 'Pick a valid role.');
    update.roleId = role._id;
  }
  if (body.password) { update.passwordHash = await bcrypt.hash(body.password, 10); delete update.password; update.failedLoginCount = 0; update.lockedUntil = null; update.passwordChangedAt = new Date(); }
  if (String(id) === actor.id && (body.status === 'inactive' || (body.roleKey && body.roleKey !== actor.roleKey))) {
    throw ApiError.badRequest('SELF_CHANGE', 'You cannot deactivate yourself or change your own role.');
  }
  return runInTransaction(async (s) => {
    const before = await User.findById(id).session(s).lean();
    if (!before) throw ApiError.notFound('User');
    const u = await User.findByIdAndUpdate(id, update, { returnDocument: 'after', runValidators: true, session: s });
    // A password reset or deactivation signs the user out everywhere: refresh tokens are revoked here,
    // and access tokens issued before passwordChangedAt are refused by authenticate().
    if (body.status === 'inactive' || body.password) await Session.updateMany({ userId: id, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session: s });
    const action = body.status === 'inactive' ? 'user.deactivate' : body.status === 'active' && before.status !== 'active' ? 'user.activate' : 'user.update';
    await audit.record(actor, {
      action, entity: 'users', recordId: u._id, recordRef: u.name,
      before: { roleKey: before.roleKey, status: before.status }, after: { roleKey: u.roleKey, status: u.status },
      summary: body.password ? 'password reset' : undefined,
    }, s);
    return publicUser(u);
  });
}

async function updateRole(actor, key, { permissions, name }) {
  const { ALL_PERMISSIONS } = require('../../config/permissions');
  const bad = (permissions || []).filter((p) => !ALL_PERMISSIONS.includes(p));
  if (bad.length) throw ApiError.badRequest('UNKNOWN_PERMISSION', `Unknown permission: ${bad.join(', ')}`);
  if (key === 'admin' && permissions && !permissions.includes('users:manage')) throw ApiError.badRequest('LOCKOUT', 'Admin must keep users:manage so someone can manage roles.');
  return runInTransaction(async (s) => {
    const before = await Role.findOne({ key }).session(s).lean();
    if (!before) throw ApiError.notFound('Role');
    const role = await Role.findOneAndUpdate({ key }, { $set: { ...(permissions ? { permissions } : {}), ...(name ? { name } : {}) } }, { returnDocument: 'after', session: s });
    const added = (permissions || []).filter((p) => !before.permissions.includes(p));
    const removed = before.permissions.filter((p) => permissions && !permissions.includes(p));
    await audit.record(actor, { action: 'role.update', entity: 'roles', recordId: role._id, recordRef: role.name, summary: `+${added.join(',') || '0'} -${removed.join(',') || '0'}` }, s);
    require('../../middleware/auth').clearRoleCache();
    return role;
  });
}

module.exports = { login, refresh, logout, profile, listUsers, createUser, updateUser, updateRole };
