const crypto = require('crypto');
const ApiError = require('../../utils/ApiError');
const { runInTransaction } = require('../../utils/transaction');
const { paginate, pageMeta } = require('../../utils/pagination');
const { assertLocationAccess, hasAllLocations } = require('../../middleware/scope');
const { getProvider } = require('../../integrations/payment');
const Payment = require('./payment.model');
const { TRANSITIONS } = require('./payment.model');
const Sale = require('../sales/sale.model');
const Retailer = require('../parties/retailer.model');
const Location = require('../inventory/location.model');
const Receipt = require('../receipts/receipt.model');
const receipts = require('../receipts/receipt.service');
const audit = require('../audit/audit.service');
const notifications = require('../notifications/notification.service');

const pkr = (p) => `PKR ${(p / 100).toLocaleString('en-PK')}`;
const METHOD_LABEL = { cash: 'Cash', bank_transfer: 'Bank transfer', digital: 'JazzCash / Easypaisa', cod: 'Cash on delivery' };

function paymentStatusOf(s) {
  if (s.amountRefunded > 0 && s.amountPaid === 0) return 'refunded';
  if (s.amountRefunded > 0) return 'partially_refunded';
  if (s.balanceDue <= 0 && s.amountPaid > 0) return 'paid';
  if (s.amountPaid > 0) return 'partial';
  return 'unpaid';
}

async function refreshPaymentStatus(session, saleId) {
  const s = await Sale.findById(saleId).session(session);
  const status = paymentStatusOf(s);
  if (s.paymentStatus !== status) { s.paymentStatus = status; await s.save({ session }); }
  return s;
}

function assertTransition(from, to) {
  if (!(TRANSITIONS[from] || []).includes(to)) throw ApiError.conflict('INVALID_TRANSITION', `A ${from} payment cannot become ${to}.`);
}

async function contextNames(sale, session) {
  const [loc, ret] = await Promise.all([
    Location.findById(sale.locationId).session(session).lean(),
    sale.retailerId ? Retailer.findById(sale.retailerId).session(session).lean() : null,
  ]);
  return { locationName: loc?.name, customerName: ret?.name || 'Walk-in customer' };
}

/**
 * Records one payment against a sale INSIDE the caller's transaction.
 * Guard: amount <= balanceDue - amountPending (conditional update), so a sale can never be over-paid,
 * even by two staff recording at the same moment.
 */
async function applyPayment(session, { sale, user, method, amount, status, provider, providerRef, reference, tendered, idempotencyKey }) {
  const inc = status === 'completed' ? { amountPaid: amount, balanceDue: -amount } : { amountPending: amount };
  const updated = await Sale.findOneAndUpdate(
    { _id: sale._id, status: 'completed', $expr: { $gte: [{ $subtract: ['$balanceDue', '$amountPending'] }, amount] } },
    { $inc: inc }, { returnDocument: 'after', session },
  );
  if (!updated) {
    const cur = await Sale.findById(sale._id).session(session).lean();
    if (!cur || cur.status !== 'completed') throw ApiError.conflict('SALE_CANCELLED', 'This sale was cancelled.');
    throw ApiError.badRequest('OVERPAYMENT', `Amount is more than the balance due (${pkr(cur.balanceDue - cur.amountPending)}).`, { max: cur.balanceDue - cur.amountPending });
  }
  const now = new Date();
  const [payment] = await Payment.create([{
    saleId: sale._id, saleNumber: sale.number, retailerId: sale.retailerId, locationId: sale.locationId,
    method, provider, amount, tendered, reference, status, idempotencyKey, providerRef,
    statusHistory: [{ status, at: now, by: user._id }], completedAt: status === 'completed' ? now : undefined, recordedBy: user._id,
  }], { session });
  const fresh = await refreshPaymentStatus(session, sale._id);
  let receipt = null;
  if (status === 'completed') {
    if (sale.retailerId) await Retailer.updateOne({ _id: sale.retailerId }, { $inc: { balance: -amount } }, { session });
    receipt = await receipts.issue(session, { type: 'receipt', sale: fresh, payment, user, ...(await contextNames(fresh, session)) });
  }
  await audit.record(user, {
    action: 'payment.record', entity: 'payments', recordId: payment._id,
    recordRef: `${sale.number} · ${METHOD_LABEL[method]} ${pkr(amount)}${receipt ? ` · ${receipt.number}` : ''}`, summary: status,
  }, session);
  return { payment, receipt, sale: fresh };
}

/** Calls the provider OUTSIDE any transaction. Returns the status to record. */
async function chargeIfOnline({ method, amount, wallet, reference, idempotencyKey }) {
  if (method === 'digital') {
    const r = await getProvider().charge({ amount, wallet, reference, idempotencyKey });
    return { status: r.status, providerRef: r.providerRef, message: r.message };
  }
  if (method === 'cash') return { status: 'completed' };
  return { status: 'pending' }; // bank transfer and COD wait for confirmation
}

async function findByKey(idempotencyKey) {
  const p = await Payment.findOne({ idempotencyKey }).lean();
  if (!p) return null;
  const receipt = await Receipt.findOne({ paymentId: p._id, type: 'receipt' }).lean();
  return { payment: p, receipt: receipt ? { ...receipt, verifyCode: receipts.verifyCode(receipt.signature) } : null, duplicate: true };
}

async function recordFailed({ sale, user, method, amount, provider, providerRef, idempotencyKey, message }) {
  await runInTransaction(async (session) => {
    await Payment.create([{
      saleId: sale._id, saleNumber: sale.number, retailerId: sale.retailerId, locationId: sale.locationId, method, provider, amount,
      // A declined attempt must not hold the key: the cashier's retry is a new attempt, not a replay of a failure.
      // The provider ref goes in the note, not the unique providerRef field, so a retried attempt can be declined again.
      status: 'failed', idempotencyKey: `${idempotencyKey}:failed:${crypto.randomUUID()}`,
      statusHistory: [{ status: 'failed', at: new Date(), by: user._id, note: providerRef ? `${message} (provider ref ${providerRef})` : message }], recordedBy: user._id,
    }], { session });
    await audit.record(user, { action: 'payment.failed', entity: 'payments', recordRef: `${sale.number} · ${pkr(amount)}`, summary: message }, session);
  });
}

function assertSaleAccess(user, sale) {
  if (user.dataScope === 'own_retailer') {
    if (String(sale.retailerId) !== user.retailerId) throw ApiError.notFound('Sale');
  } else assertLocationAccess(user, sale.locationId);
}

/** POST /sales/:id/payments */
async function record(user, saleId, { method, amount, wallet, reference, tendered, idempotencyKey }) {
  const key = idempotencyKey || crypto.randomUUID();
  const dup = await findByKey(key);
  if (dup) {
    // A key only replays the SAME request. Reusing it for another sale, amount or method is a client bug,
    // and silently answering "recorded" would hide a payment that was never saved.
    const p = dup.payment;
    if (String(p.saleId) !== String(saleId) || p.amount !== amount || p.method !== method) {
      throw ApiError.conflict('IDEMPOTENCY_KEY_REUSED', 'This payment key was already used for a different payment. Refresh and try again.');
    }
    return dup;
  }
  const sale = await Sale.findById(saleId).lean();
  if (!sale) throw ApiError.notFound('Sale');
  assertSaleAccess(user, sale);
  if (sale.status !== 'completed') throw ApiError.conflict('SALE_CANCELLED', 'This sale was cancelled.');
  if (amount > sale.balanceDue - sale.amountPending) throw ApiError.badRequest('OVERPAYMENT', `Amount is more than the balance due (${pkr(sale.balanceDue - sale.amountPending)}).`, { max: sale.balanceDue - sale.amountPending });
  if (method === 'cash' && tendered && tendered < amount) throw ApiError.badRequest('TENDERED_TOO_LOW', 'Cash received is less than the amount.');

  const charge = await chargeIfOnline({ method, amount, wallet, reference, idempotencyKey: key });
  if (charge.status === 'failed') {
    await recordFailed({ sale, user, method, amount, provider: wallet, providerRef: charge.providerRef, idempotencyKey: key, message: charge.message });
    throw new ApiError(402, 'PAYMENT_FAILED', `${charge.message} Nothing was charged.`);
  }
  try {
    return await runInTransaction((session) => applyPayment(session, {
      sale, user, method, amount, status: charge.status, provider: wallet, providerRef: charge.providerRef, reference, tendered, idempotencyKey: key,
    }));
  } catch (err) {
    if (err?.code === 11000) { const again = await findByKey(key); if (again) return again; }
    throw err;
  }
}

/** POST /payments/:id/confirm  (pending -> completed | failed). A duplicate confirmation is ignored. */
async function confirm(user, paymentId, { outcome, providerRef, note }) {
  const existing = await Payment.findById(paymentId).lean();
  if (!existing) throw ApiError.notFound('Payment');
  const sale0 = await Sale.findById(existing.saleId).lean();
  assertSaleAccess(user, sale0);
  if (existing.status !== 'pending') {
    if (existing.status === outcome) return { payment: existing, duplicate: true, receipt: await Receipt.findOne({ paymentId, type: 'receipt' }).lean() };
    assertTransition(existing.status, outcome);
  }
  const result = await runInTransaction(async (session) => {
    const payment = await Payment.findOneAndUpdate(
      { _id: paymentId, status: 'pending' },
      { $set: { status: outcome, ...(outcome === 'completed' ? { completedAt: new Date() } : {}), ...(providerRef ? { providerRef } : {}) },
        $push: { statusHistory: { status: outcome, at: new Date(), by: user._id, note } } },
      { returnDocument: 'after', session },
    );
    if (!payment) return { duplicate: true, payment: await Payment.findById(paymentId).session(session).lean() };
    const inc = outcome === 'completed' ? { amountPending: -payment.amount, amountPaid: payment.amount, balanceDue: -payment.amount } : { amountPending: -payment.amount };
    await Sale.updateOne({ _id: payment.saleId }, { $inc: inc }, { session });
    const sale = await refreshPaymentStatus(session, payment.saleId);
    let receipt = null;
    if (outcome === 'completed') {
      if (sale.retailerId) await Retailer.updateOne({ _id: sale.retailerId }, { $inc: { balance: -payment.amount } }, { session });
      receipt = await receipts.issue(session, { type: 'receipt', sale, payment, user, ...(await contextNames(sale, session)) });
    }
    await audit.record(user, { action: `payment.${outcome === 'completed' ? 'confirm' : 'fail'}`, entity: 'payments', recordId: payment._id, recordRef: `${sale.number} · ${pkr(payment.amount)}`, before: { status: 'pending' }, after: { status: outcome } }, session);
    return { payment, receipt, sale };
  });
  return result;
}

/** POST /payments/:id/refund (completed -> refunded). Creates a credit note; the original receipt never changes. */
async function refund(user, paymentId, { reason }, { session: outer, skipSaleBalance } = {}) {
  const p0 = await Payment.findById(paymentId).session(outer || null).lean();
  if (!p0) throw ApiError.notFound('Payment');
  if (p0.kind === 'refund') throw ApiError.conflict('INVALID_TRANSITION', 'A refund cannot itself be refunded.');
  assertTransition(p0.status, 'refunded');
  const REFUND_EXCEEDS_PAID = () => ApiError.conflict('REFUND_EXCEEDS_PAID',
    'Part of this payment was already paid back through a return, so it cannot be refunded in full. Return the remaining items instead.');
  if (!outer) {
    const sale0 = await Sale.findById(p0.saleId).lean();
    assertSaleAccess(user, sale0);
    // Checked before the provider is asked to send money back, so a refund that would fail never reaches the wallet.
    if (p0.amount > (sale0.amountPaid || 0)) throw REFUND_EXCEEDS_PAID();
    if (p0.method === 'digital' && p0.providerRef) await getProvider().refund({ providerRef: p0.providerRef, amount: p0.amount });
  }
  const work = async (session) => {
    const payment = await Payment.findOneAndUpdate(
      { _id: paymentId, status: 'completed' },
      { $set: { status: 'refunded' }, $push: { statusHistory: { status: 'refunded', at: new Date(), by: user._id, note: reason } } },
      { returnDocument: 'after', session },
    );
    if (!payment) throw ApiError.conflict('INVALID_TRANSITION', 'This payment was already refunded.');
    const inc = { amountPaid: -payment.amount, amountRefunded: payment.amount, ...(skipSaleBalance ? {} : { balanceDue: payment.amount }) };
    // Conditional on the money still held, so the sale can never be refunded more than was paid (this used to
    // reach the database validator and come back as a 500).
    const upd = await Sale.updateOne({ _id: payment.saleId, amountPaid: { $gte: payment.amount } }, { $inc: inc }, { session });
    if (!upd.matchedCount) throw REFUND_EXCEEDS_PAID();
    const sale = await refreshPaymentStatus(session, payment.saleId);
    if (sale.retailerId && !skipSaleBalance) await Retailer.updateOne({ _id: sale.retailerId }, { $inc: { balance: payment.amount } }, { session });
    const original = await Receipt.findOne({ paymentId, type: 'receipt' }).session(session).lean();
    const creditNote = await receipts.issue(session, { type: 'credit_note', sale, payment, user, original, ...(await contextNames(sale, session)) });
    await audit.record(user, { action: 'payment.refund', entity: 'payments', recordId: payment._id, recordRef: `${sale.number} · ${pkr(payment.amount)} · ${creditNote.number}`, summary: reason, before: { status: 'completed' }, after: { status: 'refunded' } }, session);
    return { payment, creditNote, sale };
  };
  return outer ? work(outer) : runInTransaction(work);
}

async function list(user, query) {
  const { page, limit, skip } = paginate(query, { defaultLimit: 25 });
  const filter = {};
  if (user.dataScope === 'own_retailer') filter.retailerId = user.retailerId;
  else if (!hasAllLocations(user)) filter.locationId = { $in: user.locationIds };
  if (query.status) filter.status = query.status;
  if (query.method) filter.method = query.method;
  if (query.saleId) filter.saleId = query.saleId;
  if (query.retailerId && user.dataScope !== 'own_retailer') filter.retailerId = query.retailerId;
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) filter.createdAt.$gte = new Date(query.from);
    if (query.to) filter.createdAt.$lte = new Date(query.to);
  }
  const [rows, total] = await Promise.all([
    Payment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('retailerId', 'name').populate('recordedBy', 'name').lean(),
    Payment.countDocuments(filter),
  ]);
  const ids = rows.map((r) => r._id);
  const recs = await Receipt.find({ paymentId: { $in: ids } }).select('paymentId number type').lean();
  const items = rows.map((p) => ({
    ...p, retailerName: p.retailerId?.name, retailerId: p.retailerId?._id, recordedByName: p.recordedBy?.name, recordedBy: p.recordedBy?._id,
    receiptNumber: recs.find((r) => String(r.paymentId) === String(p._id) && r.type === 'receipt')?.number,
    creditNoteNumber: recs.find((r) => String(r.paymentId) === String(p._id) && r.type === 'credit_note')?.number,
  }));
  return { items, meta: pageMeta(page, limit, total) };
}

module.exports = { applyPayment, chargeIfOnline, record, confirm, refund, list, findByKey, recordFailed, paymentStatusOf, refreshPaymentStatus, METHOD_LABEL, assertSaleAccess, notifications };
