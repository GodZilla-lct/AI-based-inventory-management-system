const router = require('express').Router();
const { ok } = require('../../utils/respond');
const svc = require('./notification.service');
const User = require('../auth/user.model');

// Every signed-in user can read their own notifications (no extra permission).
router.get('/', async (req, res) => {
  const { items, unread } = await svc.listFor(req.user, { unreadOnly: req.query.unread === 'true' });
  ok(res, items, 200, { unread });
});
router.patch('/read-all', async (req, res) => { await svc.markAllRead(req.user); ok(res, { done: true }); });
router.patch('/:id/read', async (req, res) => { await svc.markRead(req.user, req.params.id); ok(res, { done: true }); });
router.post('/devices', async (req, res) => {
  const token = String(req.body?.token || '').slice(0, 300);
  if (token) await User.updateOne({ _id: req.user._id }, { $addToSet: { deviceTokens: token } });
  ok(res, { registered: Boolean(token) });
});

module.exports = router;
