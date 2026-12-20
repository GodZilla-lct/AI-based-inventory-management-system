const router = require('express').Router();
const { requirePermission } = require('../../middleware/auth');
const { validate } = require('../../middleware/validate');
const { ok } = require('../../utils/respond');
const v = require('./sale.validation');
const svc = require('./sale.service');
const payments = require('../payments/payment.service');
const returns = require('./return.service');

router.get('/sales', requirePermission('sale:read'), async (req, res) => {
  const { items, meta } = await svc.list(req.user, req.query);
  ok(res, items, 200, meta);
});
router.get('/sales/:id', requirePermission('sale:read'), async (req, res) => ok(res, await svc.detail(req.user, req.params.id)));
router.post('/sales', requirePermission('sale:create'), validate(v.shopSale), async (req, res) => {
  const r = await svc.createShopSale(req.user, req.body);
  ok(res, r, r.duplicate ? 200 : 201);
});
router.post('/sales/retailer-orders', requirePermission('order:create'), validate(v.retailerOrder), async (req, res) => {
  const r = await svc.createRetailerOrder(req.user, req.body);
  ok(res, r, r.duplicate ? 200 : 201);
});
router.post('/sales/:id/cancel', requirePermission('sale:cancel'), validate(v.cancel), async (req, res) => ok(res, await svc.cancel(req.user, req.params.id, req.body)));
router.patch('/sales/:id/dispatch', requirePermission('dispatch:manage'), validate(v.dispatch), async (req, res) => ok(res, await svc.setDispatchStatus(req.user, req.params.id, req.body.status)));

router.post('/sales/:id/returns', requirePermission('sale:return'), validate(v.saleReturn), async (req, res) => {
  const r = await returns.processReturn(req.user, req.params.id, req.body);
  ok(res, r, r.duplicate ? 200 : 201);
});
router.get('/returns', requirePermission('sale:read'), async (req, res) => {
  const { items, meta } = await returns.list(req.user, req.query);
  ok(res, items, 200, meta);
});

router.post('/sales/:id/payments', requirePermission('payment:record'), validate(v.payment), async (req, res) => {
  const r = await payments.record(req.user, req.params.id, req.body);
  ok(res, r, r.duplicate ? 200 : 201);
});
router.get('/payments', requirePermission('payment:read'), async (req, res) => {
  const { items, meta } = await payments.list(req.user, req.query);
  ok(res, items, 200, meta);
});
router.post('/payments/:id/confirm', requirePermission('payment:confirm'), validate(v.confirm), async (req, res) => ok(res, await payments.confirm(req.user, req.params.id, req.body)));
router.post('/payments/:id/refund', requirePermission('payment:refund'), validate(v.refund), async (req, res) => ok(res, await payments.refund(req.user, req.params.id, req.body)));

module.exports = router;
