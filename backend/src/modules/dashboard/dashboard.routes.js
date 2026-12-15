const router = require('express').Router();
const { requirePermission } = require('../../middleware/auth');
const { ok } = require('../../utils/respond');
const svc = require('./dashboard.service');

router.get('/summary', requirePermission('dashboard:read'), async (req, res) => ok(res, await svc.summary(req.user, req.query)));
router.get('/sales-series', requirePermission('dashboard:read'), async (req, res) => ok(res, await svc.salesSeries(req.user, req.query)));
router.get('/trends', requirePermission('dashboard:read'), async (req, res) => ok(res, await svc.trending(req.user, req.query)));
router.get('/reports/sales', requirePermission('dashboard:read'), async (req, res) => ok(res, await svc.salesReport(req.user, req.query)));

module.exports = router;
