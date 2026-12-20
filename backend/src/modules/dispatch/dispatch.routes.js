const router = require('express').Router();
const { z } = require('zod');
const { requirePermission } = require('../../middleware/auth');
const { validate } = require('../../middleware/validate');
const { ok } = require('../../utils/respond');
const svc = require('./dispatch.service');

const text = (max) => z.string().trim().min(1).max(max);
const v = {
  assign: z.object({
    driver: z.object({ name: text(60), phone: z.string().trim().max(20).optional() }).optional(),
    vehicle: z.object({ plate: text(16).transform((s) => s.toUpperCase()), type: z.string().trim().max(30).optional() }).optional(),
    note: z.string().trim().max(200).optional(),
  }).refine((b) => b.driver || b.vehicle || b.note !== undefined, 'Send a driver, a vehicle or a note.'),
  status: z.object({
    status: z.enum(['packed', 'dispatched', 'delivered', 'returned']),
    note: z.string().trim().max(200).optional(),
    eta: z.coerce.date().optional(),
  }),
};

router.get('/', requirePermission('dispatch:read'), async (req, res) => {
  const { items, meta } = await svc.list(req.user, req.query);
  ok(res, items, 200, meta);
});
router.get('/lanes', requirePermission('dispatch:read'), async (req, res) => ok(res, await svc.lanes(req.user)));
router.get('/:id', requirePermission('dispatch:read'), async (req, res) => ok(res, await svc.detail(req.user, req.params.id)));
router.patch('/:id', requirePermission('dispatch:manage'), validate(v.assign), async (req, res) => ok(res, await svc.assign(req.user, req.params.id, req.body)));
router.post('/:id/status', requirePermission('dispatch:manage'), validate(v.status), async (req, res) => ok(res, await svc.setStatus(req.user, req.params.id, req.body)));

router.schemas = v; // used by the OpenAPI docs
module.exports = router;
