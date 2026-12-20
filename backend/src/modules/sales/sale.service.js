const crypto = require('crypto');
const ApiError = require('../../utils/ApiError');
const { runInTransaction } = require('../../utils/transaction');
const { paginate, pageMeta } = require('../../utils/pagination');
const { assertLocationAccess, hasAllLocations, canSeeCost } = require('../../middleware/scope');
const { nextNumber } = require('../shared/counter.model');
const Sale = require('./sale.model');
const Variant = require('../catalog/variant.model');
const Product = require('../catalog/product.model');
const Location = require('../inventory/location.model');
const Retailer = require('../parties/retailer.model');
const Payment = require('../payments/payment.model');
const Receipt = require('../receipts/receipt.model');
const SaleReturn = require('./saleReturn.model');
const inventory = require('../inventory/inventory.service');
const payments = require('../payments/payment.service');
const audit = require('../audit/audit.service');
const notifications = require('../notifications/notification.service');
const { verifyCode } = require('../receipts/receipt.service');
const dispatch = require('../dispatch/dispatch.service');

const pkr = (p) => `PKR ${(p / 100).toLocaleString('en-PK')}`;

/** Load variants and build priced line items (prices come from the database, never from the client). */
async function buildLines(items, priceField, allowPriceOverride) {
  const merged = new Map();
  for (const it of items) {
    const k = String(it.variantId);
    const prev = merged.get(k);
    merged.set(k, prev ? { ...prev, quantity: prev.quantity + it.quantity, discount: (prev.discount || 0) + (it.discount || 0) } : { ...it });
  }
  const list = [...merged.values()];
  const variants = await Variant.find({ _id: { $in: list.map((i) => i.variantId) } }).lean();
  const products = await Product.find({ _id: { $in: variants.map((v) => v.productId) } }).lean();
  return list.map((it) => {
    const v = variants.find((x) => String(x._id) === String(it.variantId));
    if (!v || v.status !== 'active') throw ApiError.badRequest('UNKNOWN_VARIANT', 'One of the items is not available for sale.');
    const p = products.find((x) => String(x._id) === String(v.productId));
    if (!p || p.status !== 'active') throw ApiError.badRequest('UNKNOWN_VARIANT', `${p?.name || v.sku} is not on sale.`);
    const unitPrice = allowPriceOverride && Number.isInteger(it.unitPrice) ? it.unitPrice : v[priceField];
    const gross = unitPrice * it.quantity;
    const discount = Math.min(it.discount || 0, gross);
    return {
      variantId: v._id, productId: p._id, sku: v.sku, name: `${p.name} · ${v.size} / ${v.color}`,
      quantity: it.quantity, unitPrice, unitCost: v.costPrice, discount, lineTotal: gross - discount,
    };
  });
}

const totals = (lines, orderDiscount = 0) => {
  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  const discount = Math.min(orderDiscount, subtotal);
  return { subtotal, discount, total: subtotal - discount, itemCount: lines.reduce((s, l) => s + l.quantity, 0) };
};

async function deductStock(session, sale, lines, user) {
  for (const l of lines) {
    await inventory.move(session, {
      variantId: l.variantId, productId: l.productId, locationId: sale.locationId, delta: -l.quantity, type: 'sale',
      reference: { kind: 'sale', id: sale._id, number: sale.number }, userId: user._id,
    });
  }
}

async function existingSaleForKey(key) {
  if (!key) return null;
  const s = await Sale.findOne({ idempotencyKey: key }).lean();
  return s ? { ...(await detail(null, s._id, { skipScope: true })), duplicate: true } : null;
}

/** Shop sale: paid in full now (cash or wallet). Stock, sale, payment, receipt and audit commit together. */
async function createShopSale(user, { locationId, items, discount, payment, idempotencyKey }) {
  const key = idempotencyKey || crypto.randomUUID();
  const dup = await existingSaleForKey(key);
  if (dup) return dup;
  assertLocationAccess(user, locationId);
  const location = await Location.findById(locationId).lean();
  if (!location || location.status !== 'active') throw ApiError.notFound('Location');
  const lines = await buildLines(items, 'sellingPrice', false);
  const t = totals(lines, discount);
  if (payment.method === 'cash' && (payment.tendered ?? t.total) < t.total) throw ApiError.badRequest('TENDERED_TOO_LOW', `Cash received is less than the total (${pkr(t.total)}).`);

  // 1. Online methods: provider first, outside any transaction.
  const payKey = `${key}:p1`;
  const charge = await payments.chargeIfOnline({ method: payment.method, amount: t.total, wallet: payment.wallet, reference: payment.reference, idempotencyKey: payKey });
  if (charge.status === 'failed') throw new ApiError(402, 'PAYMENT_FAILED', `${charge.message} The sale was not saved and stock was not changed.`);
  if (charge.status !== 'completed') throw ApiError.badRequest('METHOD_NOT_ALLOWED', 'Shop sales must be paid in full with cash or a wallet.');

  // 2. One transaction for everything.
  let result;
  try {
    result = await runInTransaction(async (session) => {
      const number = await nextNumber('sale', session);
      const [sale] = await Sale.create([{
        number, channel: 'shop', locationId, lineItems: lines, ...t, balanceDue: t.total, createdBy: user._id, idempotencyKey: key,
      }], { session });
      await deductStock(session, sale, lines, user);
      const paid = await payments.applyPayment(session, {
        sale, user, method: payment.method, amount: t.total, status: 'completed', provider: payment.wallet,
        providerRef: charge.providerRef, reference: payment.reference, tendered: payment.method === 'cash' ? (payment.tendered ?? t.total) : undefined, idempotencyKey: payKey,
      });
      await audit.record(user, { action: 'sale.create', entity: 'sales', recordId: sale._id, recordRef: `${number} · ${location.name} · ${pkr(t.total)}`, summary: `${t.itemCount} items · receipt ${paid.receipt.number}` }, session);
      return { saleId: sale._id };
    });
  } catch (err) {
    if (err?.code === 11000 && /idempotencyKey/.test(err.message)) { const again = await existingSaleForKey(key); if (again) return again; }
    throw err;
  }
  notifications.checkLowStock(lines.map((l) => ({ variantId: l.variantId, locationId })));
  return detail(user, result.saleId);
}

/** Retailer order: wholesale prices, ships from the warehouse, optional upfront payment, rest on credit. */
async function createRetailerOrder(user, { retailerId, locationId, items, discount, payment, dueDays, note, idempotencyKey }) {
  const key = idempotencyKey || crypto.randomUUID();
  const dup = await existingSaleForKey(key);
  if (dup) return dup;
  const retailer = await Retailer.findById(retailerId).lean();
  if (!retailer || retailer.status !== 'active') throw ApiError.notFound('Retailer');
  const location = locationId ? await Location.findById(locationId).lean() : await Location.findOne({ type: 'warehouse', status: 'active' }).lean();
  if (!location) throw ApiError.notFound('Location');
  assertLocationAccess(user, location._id);
  const lines = await buildLines(items, 'wholesalePrice', user.permissions.has('credit:override'));
  const t = totals(lines, discount);
  const upfront = payment?.amount || 0;
  if (upfront > t.total) throw ApiError.badRequest('OVERPAYMENT', 'Upfront payment is more than the order total.');

  const willOwe = retailer.balance + t.total - (payment && ['cash', 'digital'].includes(payment.method) ? upfront : 0);
  if (willOwe > retailer.creditLimit && !user.permissions.has('credit:override')) {
    throw ApiError.conflict('CREDIT_LIMIT', `This order takes ${retailer.name} to ${pkr(willOwe)}, over their ${pkr(retailer.creditLimit)} limit. A user with credit override must place it.`, { willOwe, creditLimit: retailer.creditLimit });
  }

  const payKey = `${key}:p1`;
  let charge = null;
  if (payment && upfront > 0) {
    charge = await payments.chargeIfOnline({ method: payment.method, amount: upfront, wallet: payment.wallet, reference: payment.reference, idempotencyKey: payKey });
    if (charge.status === 'failed') throw new ApiError(402, 'PAYMENT_FAILED', `${charge.message} The order was not saved.`);
  }

  let result;
  try {
    result = await runInTransaction(async (session) => {
      const number = await nextNumber('retailer_order', session);
      const [sale] = await Sale.create([{
        number, channel: 'retailer', locationId: location._id, retailerId, lineItems: lines, ...t, balanceDue: t.total,
        dispatchStatus: 'confirmed', dueDate: new Date(Date.now() + (dueDays ?? retailer.creditTermsDays) * 864e5), note,
        createdBy: user._id, idempotencyKey: key,
      }], { session });
      await deductStock(session, sale, lines, user);
      await dispatch.createForOrder(session, { sale, retailer, location, user });
      await Retailer.updateOne({ _id: retailerId }, { $inc: { balance: t.total } }, { session });
      await audit.record(user, { action: 'order.create', entity: 'sales', recordId: sale._id, recordRef: `${number} · ${retailer.name} · ${pkr(t.total)}`, summary: `${t.itemCount} pcs${willOwe > retailer.creditLimit ? ' · over credit limit (override)' : ''}` }, session);
      if (charge) {
        await payments.applyPayment(session, {
          sale, user, method: payment.method, amount: upfront, status: charge.status, provider: payment.wallet,
          providerRef: charge.providerRef, reference: payment.reference, idempotencyKey: payKey,
        });
      }
      return { saleId: sale._id };
    });
  } catch (err) {
    if (err?.code === 11000 && /idempotencyKey/.test(err.message)) { const again = await existingSaleForKey(key); if (again) return again; }
    throw err;
  }
  notifications.checkLowStock(lines.map((l) => ({ variantId: l.variantId, locationId: location._id })));
  const after = await Retailer.findById(retailerId).lean();
  if (after.balance > after.creditLimit) {
    await notifications.create({ roleKeys: ['admin'], type: 'credit', severity: 'warning', title: after.name, message: `Over credit limit by ${pkr(after.balance - after.creditLimit)}`, link: `/sales?tab=retailers`, dedupeKey: `credit:${after._id}` });
  }
  return detail(user, result.saleId);
}

/** Cancel: restore stock, refund completed payments (credit notes), void pending ones. All in one transaction. */
async function cancel(user, saleId, { reason }) {
  const s0 = await Sale.findById(saleId).lean();
  if (!s0) throw ApiError.notFound('Sale');
  payments.assertSaleAccess(user, s0);
  if (s0.status !== 'completed') throw ApiError.conflict('INVALID_TRANSITION', 'This sale is already cancelled.');
  if (s0.returnedAmount > 0) throw ApiError.conflict('HAS_RETURNS', 'This sale already has returns. Return the remaining items instead of cancelling.');
  await runInTransaction(async (session) => {
    const sale = await Sale.findOneAndUpdate({ _id: saleId, status: 'completed' }, { $set: { status: 'cancelled', cancelledAt: new Date(), cancelReason: reason, ...(s0.channel === 'retailer' ? { dispatchStatus: 'returned' } : {}) } }, { returnDocument: 'after', session });
    if (!sale) throw ApiError.conflict('INVALID_TRANSITION', 'This sale is already cancelled.');
    for (const l of sale.lineItems) {
      await inventory.move(session, { variantId: l.variantId, productId: l.productId, locationId: sale.locationId, delta: l.quantity, type: 'cancel_restore', reason, reference: { kind: 'sale', id: sale._id, number: sale.number }, userId: user._id });
    }
    const pending = await Payment.find({ saleId, status: 'pending' }).session(session);
    for (const p of pending) {
      await Payment.updateOne({ _id: p._id, status: 'pending' }, { $set: { status: 'failed' }, $push: { statusHistory: { status: 'failed', at: new Date(), by: user._id, note: 'Sale cancelled' } } }, { session });
    }
    if (pending.length) await Sale.updateOne({ _id: saleId }, { $set: { amountPending: 0 } }, { session });
    const completed = await Payment.find({ saleId, status: 'completed' }).session(session).lean();
    for (const p of completed) await payments.refund(user, p._id, { reason: `Sale cancelled: ${reason}` }, { session, skipSaleBalance: true });
    if (sale.retailerId && sale.balanceDue > 0) await Retailer.updateOne({ _id: sale.retailerId }, { $inc: { balance: -sale.balanceDue } }, { session });
    await Sale.updateOne({ _id: saleId }, { $set: { balanceDue: 0 } }, { session });
    await payments.refreshPaymentStatus(session, saleId);
    if (sale.channel === 'retailer') await dispatch.onOrderCancelled(session, saleId, user, reason);
    await audit.record(user, { action: 'sale.cancel', entity: 'sales', recordId: sale._id, recordRef: `${sale.number} · ${pkr(sale.total)}`, summary: reason }, session);
  });
  return detail(user, saleId);
}

/** Older endpoint, kept for the mobile app: moves the order's delivery record (which keeps dispatchStatus in step). */
async function setDispatchStatus(user, saleId, status) {
  const s0 = await Sale.findById(saleId).lean();
  if (!s0 || s0.channel !== 'retailer') throw ApiError.notFound('Order');
  await dispatch.setStatusForSale(user, saleId, status);
  return Sale.findById(saleId).lean();
}

function scopeFilter(user) {
  if (user.dataScope === 'own_retailer') return { retailerId: user.retailerId };
  if (!hasAllLocations(user)) return { locationId: { $in: user.locationIds } };
  return {};
}

async function list(user, query) {
  const { page, limit, skip } = paginate(query, { defaultLimit: 25 });
  const filter = { ...scopeFilter(user) };
  if (query.channel) filter.channel = query.channel;
  if (query.status) filter.status = query.status;
  if (query.paymentStatus) filter.paymentStatus = { $in: String(query.paymentStatus).split(',') };
  if (query.locationId) {
    // Narrow within the user's scope; never widen it. Retailers keep their retailerId filter, so this only narrows for them.
    if (user.dataScope !== 'own_retailer') assertLocationAccess(user, query.locationId);
    filter.locationId = query.locationId;
  }
  if (query.retailerId && user.dataScope !== 'own_retailer') filter.retailerId = query.retailerId;
  if (query.mine === 'true') filter.createdBy = user._id;
  if (query.q) filter.number = { $regex: `^${String(query.q).toUpperCase().replace(/[^A-Z0-9-]/g, '')}` };
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) filter.createdAt.$gte = new Date(query.from);
    if (query.to) filter.createdAt.$lte = new Date(query.to);
  }
  const [rows, total] = await Promise.all([
    Sale.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).select('-lineItems.unitCost')
      .populate('retailerId', 'name city').populate('locationId', 'name').populate('createdBy', 'name').lean(),
    Sale.countDocuments(filter),
  ]);
  const ids = rows.map((r) => r._id);
  const pays = await Payment.find({ saleId: { $in: ids }, status: { $in: ['completed', 'pending'] } }).select('saleId method').lean();
  const items = rows.map((s) => ({
    _id: s._id, number: s.number, channel: s.channel, status: s.status, paymentStatus: s.paymentStatus, dispatchStatus: s.dispatchStatus,
    total: s.total, amountPaid: s.amountPaid, amountPending: s.amountPending, balanceDue: s.balanceDue, itemCount: s.itemCount, lineCount: s.lineItems.length,
    retailer: s.retailerId ? { _id: s.retailerId._id, name: s.retailerId.name, city: s.retailerId.city } : null,
    location: s.locationId?.name, createdBy: s.createdBy?.name, createdAt: s.createdAt, dueDate: s.dueDate,
    methods: [...new Set(pays.filter((p) => String(p.saleId) === String(s._id)).map((p) => p.method))],
  }));
  return { items, meta: pageMeta(page, limit, total) };
}

async function detail(user, saleId, { skipScope } = {}) {
  const s = await Sale.findById(saleId).populate('retailerId').populate('locationId', 'name type').populate('createdBy', 'name').lean();
  if (!s) throw ApiError.notFound('Sale');
  if (!skipScope && user) payments.assertSaleAccess(user, { ...s, retailerId: s.retailerId?._id, locationId: s.locationId?._id });
  const [pays, recs, rets] = await Promise.all([
    Payment.find({ saleId }).sort({ createdAt: 1 }).populate('recordedBy', 'name').lean(),
    Receipt.find({ saleId }).sort({ issuedAt: 1 }).lean(),
    SaleReturn.find({ saleId }).sort({ createdAt: 1 }).populate('createdBy', 'name').lean(),
  ]);
  const showCost = user ? canSeeCost(user) : false;
  return {
    ...s,
    lineItems: s.lineItems.map((l) => (showCost ? l : { ...l, unitCost: undefined })),
    retailer: s.retailerId ? { _id: s.retailerId._id, name: s.retailerId.name, city: s.retailerId.city, creditLimit: s.retailerId.creditLimit, balance: s.retailerId.balance, creditTermsDays: s.retailerId.creditTermsDays } : null,
    retailerId: s.retailerId?._id, location: s.locationId, locationId: s.locationId?._id, createdByName: s.createdBy?.name, createdBy: s.createdBy?._id,
    payments: pays.map((p) => ({ ...p, recordedByName: p.recordedBy?.name, recordedBy: p.recordedBy?._id, receiptNumber: recs.find((r) => String(r.paymentId) === String(p._id) && r.type === 'receipt')?.number })),
    returns: rets.map((r) => ({ ...r, createdByName: r.createdBy?.name, createdBy: r.createdBy?._id })),
    receipts: recs.map((r) => ({ ...r, verifyCode: verifyCode(r.signature), signature: undefined })),
  };
}

module.exports = { createShopSale, createRetailerOrder, cancel, setDispatchStatus, list, detail };
