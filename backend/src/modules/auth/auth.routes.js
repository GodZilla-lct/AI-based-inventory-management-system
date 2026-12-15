const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const env = require('../../config/env');
const { authenticate, requirePermission } = require('../../middleware/auth');
const { validate } = require('../../middleware/validate');
const { ok } = require('../../utils/respond');
const v = require('./auth.validation');
const svc = require('./auth.service');
const Role = require('./role.model');
const { PERMISSIONS } = require('../../config/permissions');

const COOKIE = 'ss_refresh';
const cookieOpts = { httpOnly: true, sameSite: 'strict', secure: env.nodeEnv === 'production', path: '/api/v1/auth', maxAge: env.refreshTokenTtlDays * 864e5 };

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: env.nodeEnv === 'test' ? 1000 : 20, standardHeaders: true, legacyHeaders: false,
  message: { success: false, data: null, error: { code: 'RATE_LIMITED', message: 'Too many sign-in attempts. Wait a few minutes.' } } });

// Web gets the refresh token in an httpOnly cookie; mobile gets it in the body (stored in SecureStore).
function sendTokens(req, res, { accessToken, refreshToken, user }, client) {
  if (client === 'mobile') return ok(res, { accessToken, refreshToken, user });
  res.cookie(COOKIE, refreshToken, cookieOpts);
  return ok(res, { accessToken, user });
}

const authRouter = require('express').Router();
authRouter.post('/login', loginLimiter, validate(v.login), async (req, res) => {
  const result = await svc.login(req.body, { userAgent: req.headers['user-agent'] });
  sendTokens(req, res, result, req.body.client);
});
authRouter.post('/refresh', async (req, res) => {
  const fromBody = req.body?.refreshToken;
  const result = await svc.refresh(fromBody || req.cookies?.[COOKIE]);
  sendTokens(req, res, result, fromBody ? 'mobile' : 'web');
});
authRouter.post('/logout', async (req, res) => {
  await svc.logout(req.body?.refreshToken || req.cookies?.[COOKIE]);
  res.clearCookie(COOKIE, { ...cookieOpts, maxAge: undefined });
  ok(res, { signedOut: true });
});
authRouter.get('/me', authenticate, async (req, res) => ok(res, await svc.profile(req.user.id)));

router.get('/users', requirePermission('users:read'), async (_req, res) => ok(res, await svc.listUsers()));
router.post('/users', requirePermission('users:manage'), validate(v.createUser), async (req, res) => ok(res, await svc.createUser(req.user, req.body), 201));
router.patch('/users/:id', requirePermission('users:manage'), validate(v.updateUser), async (req, res) => ok(res, await svc.updateUser(req.user, req.params.id, req.body)));
router.patch('/users/:id/deactivate', requirePermission('users:manage'), async (req, res) => ok(res, await svc.updateUser(req.user, req.params.id, { status: 'inactive' })));

router.get('/roles', requirePermission('users:read'), async (_req, res) => ok(res, await Role.find().sort({ createdAt: 1 }).lean(), 200, { permissions: PERMISSIONS }));
router.patch('/roles/:key', requirePermission('users:manage'), validate(v.updateRole), async (req, res) => ok(res, await svc.updateRole(req.user, req.params.key, req.body)));

module.exports = { authRouter, usersRouter: router };
