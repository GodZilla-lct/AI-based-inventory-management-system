const router = require('express').Router();
const { requirePermission } = require('../../middleware/auth');
const { validate } = require('../../middleware/validate');
const { ok } = require('../../utils/respond');
const v = require('./inventory.validation');
const svc = require('./inventory.service');
const Location = require('./location.model');
const audit = require('../audit/audit.service');

router.get('/locations', requirePermission('location:read'), async (_req, res) => {
  ok(res, await Location.find().sort({ type: -1, name: 1 }).lean());
});
router.post('/locations', requirePermission('location:write'), validate(v.location), async (req, res) => {
  const loc = await Location.create(req.body);
  await audit.record(req.user, { action: 'location.create', entity: 'locations', recordId: loc._id, recordRef: loc.name });
  ok(res, loc, 201);
});
router.patch('/locations/:id', requirePermission('location:write'), validate(v.location.partial()), async (req, res) => {
  const loc = await Location.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after', runValidators: true });
  await audit.record(req.user, { action: 'location.update', entity: 'locations', recordId: loc?._id, recordRef: loc?.name });
  ok(res, loc);
});

router.get('/stock', requirePermission('stock:read'), async (req, res) => {
  const { items, meta, locations, counts, focusLocationIds } = await svc.listLevels(req.user, req.query);
  ok(res, items, 200, { ...meta, locations, counts, focusLocationIds });
});
router.get('/stock/variant/:variantId', requirePermission('stock:read'), async (req, res) => ok(res, await svc.variantStock(req.user, req.params.variantId)));
router.get('/stock/movements', requirePermission('stock:read'), async (req, res) => {
  const { items, meta } = await svc.listMovements(req.user, req.query);
  ok(res, items, 200, meta);
});
router.post('/stock/adjustments', requirePermission('stock:adjust'), validate(v.adjust), async (req, res) => ok(res, await svc.adjust(req.user, req.body), 201));
router.post('/stock/receive', requirePermission('stock:receive'), validate(v.receive), async (req, res) => ok(res, await svc.receive(req.user, req.body), 201));

router.get('/stock/transfers', requirePermission('stock:read'), async (req, res) => {
  const { items, meta } = await svc.listTransfers(req.user, req.query);
  ok(res, items, 200, meta);
});
router.post('/stock/transfers', requirePermission('transfer:request'), validate(v.transfer), async (req, res) => ok(res, await svc.requestTransfer(req.user, req.body), 201));
router.post('/stock/transfers/:id/approve', requirePermission('transfer:approve'), async (req, res) => ok(res, await svc.decideTransfer(req.user, req.params.id, 'approve')));
router.post('/stock/transfers/:id/reject', requirePermission('transfer:approve'), async (req, res) => ok(res, await svc.decideTransfer(req.user, req.params.id, 'reject')));

module.exports = router;
