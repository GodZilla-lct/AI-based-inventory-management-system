const router = require('express').Router();
const { z } = require('zod');
const { requirePermission } = require('../../middleware/auth');
const { validate } = require('../../middleware/validate');
const { ok } = require('../../utils/respond');
const { runInTransaction } = require('../../utils/transaction');
const { escapeRegex } = require('../../utils/pagination');
const Retailer = require('./retailer.model');
const Sale = require('../sales/sale.model');
const audit = require('../audit/audit.service');
const ApiError = require('../../utils/ApiError');

const paisa = z.coerce.number().int().min(0).max(1e12);
const schema = z.object({
  name: z.string().trim().min(2).max(80), contactName: z.string().trim().max(60).optional(), phone: z.string().trim().max(20).optional(),
  email: z.string().trim().email().optional().or(z.literal('')), city: z.string().trim().max(40).optional(), address: z.string().trim().max(200).optional(),
  creditTermsDays: z.coerce.number().int().min(0).max(180).optional(), creditLimit: paisa.optional(), status: z.enum(['active', 'inactive']).optional(),
});

router.get('/', requirePermission('retailer:read'), async (req, res) => {
  const filter = {};
  if (req.query.q) filter.name = new RegExp(escapeRegex(req.query.q), 'i');
  if (req.query.status) filter.status = req.query.status;
  const rows = await Retailer.find(filter).sort({ name: 1 }).lean();
  const overdue = await Sale.aggregate([
    { $match: { channel: 'retailer', status: 'completed', balanceDue: { $gt: 0 }, dueDate: { $lt: new Date() } } },
    { $group: { _id: '$retailerId', amount: { $sum: '$balanceDue' }, orders: { $sum: 1 } } },
  ]);
  ok(res, rows.map((r) => ({ ...r, overdue: overdue.find((o) => String(o._id) === String(r._id)) || { amount: 0, orders: 0 } })));
});
router.get('/:id', requirePermission('retailer:read'), async (req, res) => {
  const r = await Retailer.findById(req.params.id).lean();
  if (!r) throw ApiError.notFound('Retailer');
  ok(res, r);
});
router.post('/', requirePermission('retailer:write'), validate(schema), async (req, res) => {
  const r = await runInTransaction(async (s) => {
    const [doc] = await Retailer.create([{ ...req.body, balance: 0 }], { session: s });
    await audit.record(req.user, { action: 'retailer.create', entity: 'retailers', recordId: doc._id, recordRef: doc.name }, s);
    return doc;
  });
  ok(res, r, 201);
});
router.patch('/:id', requirePermission('retailer:write'), validate(schema.partial()), async (req, res) => {
  const r = await runInTransaction(async (s) => {
    const before = await Retailer.findById(req.params.id).session(s).lean();
    if (!before) throw ApiError.notFound('Retailer');
    const doc = await Retailer.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after', runValidators: true, session: s });
    const changed = Object.keys(req.body).filter((k) => String(before[k]) !== String(req.body[k]));
    await audit.record(req.user, { action: 'retailer.update', entity: 'retailers', recordId: doc._id, recordRef: doc.name, summary: changed.join(', '),
      before: Object.fromEntries(changed.map((k) => [k, before[k]])), after: Object.fromEntries(changed.map((k) => [k, req.body[k]])) }, s);
    return doc;
  });
  ok(res, r);
});

router.schemas = { retailer: schema }; // used by the OpenAPI docs
module.exports = router;
