const router = require('express').Router();
const { requirePermission } = require('../../middleware/auth');
const { ok } = require('../../utils/respond');
const svc = require('./receipt.service');

router.get('/', requirePermission('receipt:read'), async (req, res) => {
  const { items, meta } = await svc.list(req.user, req.query);
  ok(res, items, 200, meta);
});
router.get('/:id', requirePermission('receipt:read'), async (req, res) => ok(res, await svc.get(req.user, req.params.id)));

// Public: anyone holding a receipt can check its digital stamp (QR links here). Returns no private data.
const publicRouter = require('express').Router();
publicRouter.get('/verify/:number', async (req, res) => ok(res, await svc.verify(req.params.number, null)));

module.exports = { receiptRouter: router, receiptPublicRouter: publicRouter };
