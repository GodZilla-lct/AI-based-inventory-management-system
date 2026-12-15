const router = require('express').Router();
const { requirePermission } = require('../../middleware/auth');
const { ok } = require('../../utils/respond');
const audit = require('./audit.service');

router.get('/', requirePermission('audit:read'), async (req, res) => {
  const { items, meta } = await audit.search(req.query);
  ok(res, items, 200, meta);
});

module.exports = router;
