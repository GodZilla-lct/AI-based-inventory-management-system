'use strict';
const { Sale, Payment, Retailer, Location, Counter } = require('../models');
const { withTxn } = require('./tx');
const { issueReceipt } = require('./receipts.service');
const { audit } = require('./audit.service');
const { AppError, isDuplicateKey } = require('./errors');
const { recomputeSale, inc } = require('./money.pipeline');

// cash and staff-recorded card swipes complete at once; COD and bank transfer wait for confirmation;
// wallets complete only with a verified provider reference (provider called before the transaction).
const INSTANT = new Set(['cash', 'card', 'credit_note']);

async function partyAndLocation(session, sale, ctx = {}) {
  const location = ctx.location || await Location.findById(sale.locationId).session(session).lean();
  const retailer = ctx.retailer !== undefined ? ctx.retailer : (sale.retailerId ? await Retailer.findById(sale.retailerId).session(session).lean() : null);
  return { location, retailer };
}

/**
 * Records a payment against a sale inside an existing transaction.
 * Guards (all in the database, safe under concurrency):
 *  - idempotencyKey unique  -> a double-tapped "Record payment" creates one payment
 *  - sale filter $expr      -> amount <= balanceDue - amountPending (no overpayment, even with two clerks at once)
 *  - providerRef unique     -> one provider transaction cannot be used twice
 */
async function recordPaymentInTxn(session, user, saleId, p, ctx = {}) {
  if (!Number.isSafeInteger(p.amount) || p.amount <= 0) throw new AppError('BAD_AMOUNT', 'amount must be a positive whole number of paisa');
  const dup = await Payment.findOne({ idempotencyKey: p.idempotencyKey }).session(session).lean();
  if (dup) return { payment: dup, receipt: null, duplicate: true };

  let status = 'pending';
  if (INSTANT.has(p.method)) status = 'completed';
  if (['jazzcash', 'easypaisa'].includes(p.method)) {
    if (!p.providerRef || !p.providerVerified) throw new AppError('PROVIDER_UNVERIFIED', 'digital payments need a verified provider confirmation', 402);
    status = 'completed';
  }

  const money = status === 'completed' ? { amountPaid: p.amount } : { amountPending: p.amount };
  const sale = await Sale.findOneAndUpdate(
    { _id: saleId, status: { $in: ['confirmed', 'completed'] }, $expr: { $gte: [{ $subtract: ['$balanceDue', '$amountPending'] }, p.amount] } },
    [inc(money), ...recomputeSale],
    { returnDocument: 'after', session, updatePipeline: true },
  );
  if (!sale) {
    const s = await Sale.findById(saleId).session(session).lean();
    if (!s) throw new AppError('SALE_NOT_FOUND', 'sale not found', 404);
    if (!['confirmed', 'completed'].includes(s.status)) throw new AppError('SALE_NOT_PAYABLE', `sale is ${s.status}`, 409);
    throw new AppError('OVERPAYMENT', `amount is more than the open balance (${s.balanceDue - s.amountPending} paisa)`, 409, { open: s.balanceDue - s.amountPending });
  }
  const { location, retailer } = await partyAndLocation(session, sale, ctx);

  const number = await Counter.next('payment', { session });
  const [payment] = await Payment.create([{
    number, kind: 'payment', saleId: sale._id, saleNumber: sale.number, retailerId: sale.retailerId, locationId: sale.locationId,
    method: p.method, amount: p.amount, status, provider: p.provider || (p.providerRef ? 'mock' : 'manual'),
    providerRef: p.providerRef, idempotencyKey: p.idempotencyKey, reference: p.reference,
    statusHistory: [{ from: null, to: status, by: user._id }], receivedBy: user._id,
    confirmedBy: status === 'completed' ? user._id : null, confirmedAt: status === 'completed' ? new Date() : null,
    paidAt: p.paidAt || new Date(), createdBy: user._id, updatedBy: user._id,
  }], { session });

  let receipt = null;
  if (status === 'completed') {
    if (sale.retailerId) await Retailer.updateOne({ _id: sale.retailerId }, [{ $set: { balance: { $max: [0, { $subtract: ['$balance', p.amount] }] }, lastPaymentAt: '$$NOW' } }], { session, updatePipeline: true });
    receipt = await issueReceipt(session, { type: 'receipt', sale, payment, user, locationName: location.name, partyName: retailer && retailer.businessName, balanceAfter: sale.balanceDue });
    await Payment.updateOne({ _id: payment._id }, { $set: { receiptId: receipt._id } }, { session });
    if (sale.balanceDue === 0 && sale.fulfilmentStatus === 'not_required') await Sale.updateOne({ _id: sale._id }, { $set: { status: 'completed' } }, { session });
  }
  await audit(session, user, 'payment.record', { kind: 'payment', id: payment._id, number }, {
    locationId: sale.locationId, summary: `${sale.number} · ${p.method} PKR ${(p.amount / 100).toLocaleString('en-PK')} · ${status}${receipt ? ` · ${receipt.number}` : ''}`,
  });
  if (receipt) await audit(session, user, 'receipt.issue', { kind: 'receipt', id: receipt._id, number: receipt.number }, { locationId: sale.locationId });
  return { payment, receipt, duplicate: false };
}

async function recordPayment(user, saleId, p) {
  try {
    return await withTxn((session) => recordPaymentInTxn(session, user, saleId, p));
  } catch (err) {
    if (isDuplicateKey(err, 'idempotencyKey')) return { payment: await Payment.findOne({ idempotencyKey: p.idempotencyKey }).lean(), receipt: null, duplicate: true };
    if (isDuplicateKey(err, 'providerRef')) throw new AppError('DUPLICATE_PROVIDER_REF', 'this provider transaction was already recorded', 409);
    throw err;
  }
}

/**
 * pending -> completed (COD delivered, bank transfer seen in the account, provider callback).
 * A second confirmation of the same payment is ignored: no second receipt, no double count.
 */
async function confirmPayment(user, paymentId, { providerRef } = {}) {
  return withTxn(async (session) => {
    const payment = await Payment.findOneAndUpdate(
      { _id: paymentId, status: 'pending' },
      { $set: { status: 'completed', confirmedBy: user._id, confirmedAt: new Date(), updatedBy: user._id, ...(providerRef ? { providerRef } : {}) },
        $push: { statusHistory: { from: 'pending', to: 'completed', by: user._id, at: new Date() } } },
      { returnDocument: 'after', session },
    );
    if (!payment) {
      const p = await Payment.findById(paymentId).session(session).lean();
      if (!p) throw new AppError('PAYMENT_NOT_FOUND', 'payment not found', 404);
      if (p.status === 'completed') return { payment: p, receipt: null, duplicate: true }; // ignored duplicate
      throw new AppError('INVALID_TRANSITION', `invalid payment transition ${p.status} -> completed`, 409);
    }
    const sale = await Sale.findOneAndUpdate({ _id: payment.saleId }, [inc({ amountPending: -payment.amount, amountPaid: payment.amount }), ...recomputeSale], { returnDocument: 'after', session, updatePipeline: true });
    const { location, retailer } = await partyAndLocation(session, sale);
    if (sale.retailerId) await Retailer.updateOne({ _id: sale.retailerId }, [{ $set: { balance: { $max: [0, { $subtract: ['$balance', payment.amount] }] }, lastPaymentAt: '$$NOW' } }], { session, updatePipeline: true });
    const receipt = await issueReceipt(session, { type: 'receipt', sale, payment, user, locationName: location.name, partyName: retailer && retailer.businessName, balanceAfter: sale.balanceDue });
    await Payment.updateOne({ _id: payment._id }, { $set: { receiptId: receipt._id } }, { session });
    await audit(session, user, 'payment.confirm', { kind: 'payment', id: payment._id, number: payment.number }, { locationId: sale.locationId, summary: `${sale.number} · ${receipt.number}` });
    return { payment, receipt, duplicate: false };
  });
}

/** pending -> failed or cancelled. Frees the pending amount so it can be paid another way. */
async function failPayment(user, paymentId, reason, to = 'failed') {
  return withTxn(async (session) => {
    const payment = await Payment.findOneAndUpdate({ _id: paymentId, status: 'pending' },
      { $set: { status: to, failureReason: reason, updatedBy: user._id }, $push: { statusHistory: { from: 'pending', to, by: user._id, note: reason } } },
      { returnDocument: 'after', session });
    if (!payment) throw new AppError('INVALID_TRANSITION', `only pending payments can become ${to}`, 409);
    await Sale.updateOne({ _id: payment.saleId }, [inc({ amountPending: -payment.amount }), ...recomputeSale], { session, updatePipeline: true });
    await audit(session, user, `payment.${to === 'failed' ? 'fail' : 'cancel'}`, { kind: 'payment', id: payment._id, number: payment.number }, { locationId: payment.locationId, summary: reason });
    return payment;
  });
}

/**
 * Refunds `amount` of a sale inside a transaction (used by returns). The amount is spread over
 * the sale's completed payments, newest first; each original moves to partially_refunded / refunded
 * with a guarded update, and each refund gets its own credit-note receipt pointing at the original.
 */
async function refundInTxn(session, user, sale, amount, method) {
  const originals = await Payment.find({ saleId: sale._id, kind: 'payment', status: { $in: ['completed', 'partially_refunded'] } }).sort({ createdAt: -1 }).session(session);
  const out = [];
  let left = amount;
  for (const orig of originals) {
    if (left === 0) break;
    const part = Math.min(left, orig.amount - orig.refundedAmount);
    if (part <= 0) continue;
    const newStatus = orig.refundedAmount + part === orig.amount ? 'refunded' : 'partially_refunded';
    const upd = await Payment.updateOne(
      { _id: orig._id, refundedAmount: orig.refundedAmount, status: { $in: ['completed', 'partially_refunded'] } },
      { $inc: { refundedAmount: part }, $set: { status: newStatus }, $push: { statusHistory: { from: orig.status, to: newStatus, by: user._id } } },
      { session },
    );
    if (upd.modifiedCount === 0) throw new AppError('CONCURRENT_REFUND', 'payment changed during refund, try again', 409);
    const number = await Counter.next('payment', { session });
    const [refund] = await Payment.create([{
      number, kind: 'refund', saleId: sale._id, saleNumber: sale.number, retailerId: sale.retailerId, locationId: sale.locationId,
      method: method || orig.method, amount: part, originalPaymentId: orig._id, status: 'completed', provider: 'manual',
      idempotencyKey: `refund:${orig._id}:${orig.refundedAmount}`, statusHistory: [{ to: 'completed', by: user._id }],
      receivedBy: user._id, confirmedBy: user._id, confirmedAt: new Date(), createdBy: user._id,
    }], { session });
    const location = await Location.findById(sale.locationId).session(session).lean();
    const creditNote = await issueReceipt(session, { type: 'credit_note', sale, payment: refund, user, locationName: location.name, partyName: sale.retailerName, originalReceiptId: orig.receiptId, balanceAfter: sale.balanceDue });
    await Payment.updateOne({ _id: refund._id }, { $set: { receiptId: creditNote._id } }, { session });
    await audit(session, user, 'payment.refund', { kind: 'payment', id: refund._id, number }, { locationId: sale.locationId, summary: `${sale.number} · ${creditNote.number} · refunds ${orig.number}` });
    out.push({ refund, creditNote });
    left -= part;
  }
  if (left > 0) throw new AppError('REFUND_EXCEEDS_PAID', 'refund is more than the money received', 409);
  return out;
}

module.exports = { recordPaymentInTxn, recordPayment, confirmPayment, failPayment, refundInTxn };
