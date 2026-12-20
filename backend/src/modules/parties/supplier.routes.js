const router = require('express').Router();
const { z } = require('zod');
const { requirePermission } = require('../../middleware/auth');
const { validate } = require('../../middleware/validate');
const { ok } = require('../../utils/respond');
const { runInTransaction } = require('../../utils/transaction');
const { escapeRegex } = require('../../utils/pagination');
const { nextNumber } = require('../shared/counter.model');
const Supplier = require('./supplier.model');
const StockMovement = require('../inventory/stockMovement.model');
const audit = require('../audit/audit.service');
const ApiError = require('../../utils/ApiError');

const schema = z.object({
  name: z.string().trim().min(2).max(80), contactPerson: z.string().trim().max(60).optional(), phone: z.string().trim().max(20).optional(),
  email: z.string().trim().email().optional().or(z.literal('')), city: z.string().trim().max(40).optional(),
  supplies: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  paymentTermsDays: z.coerce.number().int().min(0).max(180).optional(), status: z.enum(['active', 'inactive']).optional(),
});

router.get('/', requirePermission('supplier:read'), async (req, res) => {
  const filter = {};
  if (req.query.q) filter.name = new RegExp(escapeRegex(req.query.q), 'i');
  if (req.query.status) filter.status = req.query.status;
  const rows = await Supplier.find(filter).sort({ name: 1 }).lean();
  // units received from each supplier in the last 90 days
  const since = new Date(Date.now() - 90 * 864e5);
  const recv = await StockMovement.aggregate([
    { $match: { type: 'receive', supplierId: { $in: rows.map((r) => r._id) }, createdAt: { $gte: since } } },
    { $group: { _id: '$supplierId', units: { $sum: '$quantity' }, last: { $max: '$createdAt' } } },
  ]);
  ok(res, rows.map((r) => { const x = recv.find((g) => String(g._id) === String(r._id)); return { ...r, received90d: x?.units || 0, lastReceivedAt: x?.last || null }; }));
});

router.get('/:id', requirePermission('supplier:read'), async (req, res) => {
  const s = await Supplier.findById(req.params.id).lean();
  if (!s) throw ApiError.notFound('Supplier');
  ok(res, s);
});

router.post('/', requirePermission('supplier:write'), validate(schema), async (req, res) => {
  const doc = await runInTransaction(async (session) => {
    const code = await nextNumber('supplier', session);
    const [d] = await Supplier.create([{ ...req.body, code }], { session });
    await audit.record(req.user, { action: 'supplier.create', entity: 'suppliers', recordId: d._id, recordRef: `${code} · ${d.name}` }, session);
    return d;
  });
  ok(res, doc, 201);
});

router.patch('/:id', requirePermission('supplier:write'), validate(schema.partial()), async (req, res) => {
  const doc = await runInTransaction(async (session) => {
    const before = await Supplier.findById(req.params.id).session(session).lean();
    if (!before) throw ApiError.notFound('Supplier');
    const d = await Supplier.findByIdAndUpdate(req.params.id, { $set: req.body }, { returnDocument: 'after', runValidators: true, session });
    await audit.record(req.user, { action: 'supplier.update', entity: 'suppliers', recordId: d._id, recordRef: `${d.code} · ${d.name}`, before: Object.fromEntries(Object.keys(req.body).map((k) => [k, before[k]])), after: req.body }, session);
    return d;
  });
  ok(res, doc);
});

router.schemas = { supplier: schema }; // used by the OpenAPI docs
module.exports = router;
