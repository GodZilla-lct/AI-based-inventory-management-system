const router = require('express').Router();
const { requirePermission } = require('../../middleware/auth');
const { validate } = require('../../middleware/validate');
const { ok } = require('../../utils/respond');
const v = require('./catalog.validation');
const svc = require('./catalog.service');

router.get('/categories', requirePermission('product:read'), async (_req, res) => ok(res, await svc.categories()));
router.get('/products', requirePermission('product:read'), async (req, res) => {
  const { items, meta } = await svc.list(req.user, req.query);
  ok(res, items, 200, meta);
});
router.get('/products/:id', requirePermission('product:read'), async (req, res) => ok(res, await svc.get(req.user, req.params.id)));
router.post('/products', requirePermission('product:write'), validate(v.createProduct), async (req, res) => ok(res, await svc.create(req.user, req.body), 201));
router.patch('/products/:id', requirePermission('product:write'), validate(v.updateProduct), async (req, res) => ok(res, await svc.update(req.user, req.params.id, req.body)));
router.post('/products/:id/variants', requirePermission('product:write'), validate(v.variant), async (req, res) => ok(res, await svc.addVariant(req.user, req.params.id, req.body), 201));
router.patch('/variants/:id', requirePermission('product:write'), validate(v.updateVariant), async (req, res) => ok(res, await svc.updateVariant(req.user, req.params.id, req.body)));
router.get('/variants/search', requirePermission('product:read'), async (req, res) => ok(res, await svc.searchVariants(req.user, req.query)));

module.exports = router;
