'use strict';
const { Sale, Variant, Retailer, Location, Counter } = require('../models');
const { withTxn } = require('./tx');
const { applyMovement } = require('./inventory.service');
const { recordPaymentInTxn } = require('./payments.service');
const { audit } = require('./audit.service');
const { notifyLowStock } = require('./notifications.service');
const { AppError, isDuplicateKey } = require('./errors');

/** Merge repeated variants into one line (scanning the same item twice is common at a till). */
function mergeLines(lines) {
  const map = new Map();
  for (const l of lines) {
    const k = String(l.variantId);
    const prev = map.get(k);
    if (prev) { prev.quantity += l.quantity; prev.discount = (prev.discount || 0) + (l.discount || 0); } else map.set(k, { ...l, discount: l.discount || 0 });
  }
  return [...map.values()];
}

/**
 * Creates a shop sale or a retailer order in ONE transaction:
 * stock-out per line (conditional), sale, optional first payment, receipt, retailer balance, audit.
 *   input = { channel, locationId, retailerId?, customer?, lines:[{variantId, quantity, discount?}],
 *             orderDiscount?, note?, idempotencyKey, payment?: { method, amount, idempotencyKey, providerRef?, reference? } }
 * The payment provider (for digital methods) must be called BEFORE this function; pass its verified result.
 */
async function createSale(user, input) {
  const existing = await Sale.findOne({ idempotencyKey: input.idempotencyKey }).lean();
  if (existing) return { sale: existing, duplicate: true };

  let lowStock = [];
  try {
    const result = await withTxn(async (session) => {
      lowStock = [];
      const location = await Location.findById(input.locationId).session(session).lean();
      if (!location || location.status !== 'active') throw new AppError('LOCATION_INACTIVE', 'location not found or inactive', 404);
      if (input.channel === 'shop' && location.type !== 'shop') throw new AppError('BAD_LOCATION', 'shop sales must be made at a shop');

      let retailer = null;
      if (input.channel === 'retailer') {
        retailer = await Retailer.findById(input.retailerId).session(session).lean();
        if (!retailer) throw new AppError('RETAILER_NOT_FOUND', 'retailer not found', 404);
        if (retailer.status !== 'active') throw new AppError('RETAILER_ON_HOLD', `retailer is ${retailer.status}`, 409);
      }

      const merged = mergeLines(input.lines);
      const variants = await Variant.find({ _id: { $in: merged.map((l) => l.variantId) } }).session(session).lean();
      const byId = new Map(variants.map((v) => [String(v._id), v]));
      const lines = merged.map((l) => {
        const v = byId.get(String(l.variantId));
        if (!v || v.status !== 'active') throw new AppError('VARIANT_UNAVAILABLE', `variant ${l.variantId} is not for sale`, 409);
        let unitPrice = input.channel === 'retailer' ? v.wholesalePrice : v.sellingPrice;
        if (retailer && retailer.discountPct) unitPrice = Math.round(unitPrice * (100 - retailer.discountPct) / 100);
        const gross = l.quantity * unitPrice;
        if (l.discount < 0 || l.discount > gross) throw new AppError('BAD_DISCOUNT', `discount on ${v.sku} is invalid`);
        return {
          variantId: v._id, productId: v.productId, sku: v.sku, productName: v.productName, size: v.size, color: v.color.name,
          quantity: l.quantity, unitPrice, listPrice: input.channel === 'retailer' ? v.wholesalePrice : v.sellingPrice, unitCost: v.costPrice,
          discount: l.discount, lineTotal: gross - l.discount, returnedQty: 0, returnableQty: l.quantity,
        };
      });
      const subtotal = lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);
      const lineDisc = lines.reduce((s, l) => s + l.discount, 0);
      const orderDiscount = input.orderDiscount || 0;
      if (orderDiscount > subtotal - lineDisc) throw new AppError('BAD_DISCOUNT', 'order discount exceeds the sale value');
      const total = subtotal - lineDisc - orderDiscount;
      const upfront = input.payment ? input.payment.amount : 0;
      if (upfront > total) throw new AppError('OVERPAYMENT', 'payment is more than the sale total');
      if (input.channel === 'shop' && upfront !== total) throw new AppError('SHOP_SALE_UNPAID', 'shop sales must be paid in full at the till');

      // Credit limit: orders that would push the retailer over the limit wait for approval, with no stock taken yet.
      let status = 'confirmed';
      if (retailer) {
        const ok = await Retailer.updateOne(
          { _id: retailer._id, status: 'active', $expr: { $lte: [{ $add: ['$balance', total] }, '$creditLimit'] } },
          { $inc: { balance: total }, $set: { lastOrderAt: new Date() } }, { session },
        );
        if (ok.modifiedCount === 0) status = 'pending_approval';
      }

      const number = await Counter.next(input.channel === 'shop' ? 'sale_shop' : 'retailer_order', { session });
      const [sale] = await Sale.create([{
        number, channel: input.channel, locationId: location._id, retailerId: retailer ? retailer._id : null,
        retailerName: retailer ? retailer.businessName : undefined, customer: input.customer, lines,
        subtotal, orderDiscount, discountTotal: lineDisc + orderDiscount, taxTotal: 0, total,
        amountPaid: 0, amountPending: 0, amountRefunded: 0, returnedAmount: 0, balanceDue: total,
        status, fulfilmentStatus: input.channel === 'retailer' ? 'pending' : 'not_required',
        creditApproval: status === 'pending_approval' ? { required: true, requestedAmount: total } : { required: false },
        dueDate: retailer ? new Date((input.soldAt || new Date()).getTime() + retailer.creditTermsDays * 864e5) : null,
        idempotencyKey: input.idempotencyKey, note: input.note, soldAt: input.soldAt || new Date(), createdBy: user._id, updatedBy: user._id,
      }], { session });

      if (status === 'confirmed') {
        for (const l of sale.lines) {
          const r = await applyMovement(session, {
            variant: byId.get(String(l.variantId)), locationId: location._id, type: 'sale', quantity: -l.quantity,
            ref: { kind: 'sale', id: sale._id, number, lineId: l._id }, unitCost: l.unitCost, userId: user._id, occurredAt: sale.soldAt,
          });
          if (r.becameLow) lowStock.push({ variant: r.variant, locationId: location._id, quantity: r.level.quantity });
        }
      }

      await audit(session, user, input.channel === 'shop' ? 'sale.create' : 'retailer_order.create', { kind: 'sale', id: sale._id, number }, {
        locationId: location._id, summary: `${number} · ${location.name} · PKR ${(total / 100).toLocaleString('en-PK')}${status === 'pending_approval' ? ' · awaiting credit approval' : ''}`,
      });

      let payment = null; let receipt = null;
      if (input.payment && status === 'confirmed') {
        ({ payment, receipt } = await recordPaymentInTxn(session, user, sale._id, input.payment, { location, retailer }));
      }
      return { saleId: sale._id, payment, receipt };
    });
    if (lowStock.length) await notifyLowStock(lowStock).catch(() => {}); // after commit, never inside the txn
    const sale = await Sale.findById(result.saleId).lean();
    return { sale, payment: result.payment, receipt: result.receipt, duplicate: false };
  } catch (err) {
    if (isDuplicateKey(err, 'idempotencyKey')) {
      const sale = await Sale.findOne({ idempotencyKey: input.idempotencyKey }).lean();
      if (sale) return { sale, duplicate: true };
    }
    throw err;
  }
}

/** Approves a retailer order that was over its credit limit, then takes the stock. */
async function approveCredit(user, saleId, note) {
  return withTxn(async (session) => {
    const sale = await Sale.findOneAndUpdate({ _id: saleId, status: 'pending_approval' },
      { $set: { status: 'confirmed', 'creditApproval.approvedBy': user._id, 'creditApproval.approvedAt': new Date(), 'creditApproval.note': note, updatedBy: user._id } },
      { returnDocument: 'after', session });
    if (!sale) throw new AppError('NOT_PENDING', 'order is not waiting for approval', 409);
    await Retailer.updateOne({ _id: sale.retailerId }, { $inc: { balance: sale.balanceDue } }, { session });
    for (const l of sale.lines) {
      await applyMovement(session, { variant: l.variantId, locationId: sale.locationId, type: 'sale', quantity: -l.quantity,
        ref: { kind: 'sale', id: sale._id, number: sale.number, lineId: l._id }, unitCost: l.unitCost, userId: user._id });
    }
    await audit(session, user, 'retailer_order.approve_credit', { kind: 'sale', id: sale._id, number: sale.number }, { locationId: sale.locationId, summary: note });
    return sale;
  });
}

/**
 * Cancels a sale that has no money received (cancel pending payments first) and nothing returned.
 * Restores stock with cancel_restore movements and removes the amount from the retailer balance.
 */
async function cancelSale(user, saleId, reason) {
  if (!reason) throw new AppError('REASON_REQUIRED', 'a cancel reason is required');
  return withTxn(async (session) => {
    const sale = await Sale.findOneAndUpdate(
      { _id: saleId, status: { $in: ['confirmed', 'pending_approval'] }, amountPaid: 0, amountPending: 0, returnStatus: 'none', fulfilmentStatus: { $nin: ['dispatched', 'delivered'] } },
      { $set: { status: 'cancelled', cancelledAt: new Date(), cancelledBy: user._id, cancelReason: reason, updatedBy: user._id } },
      { returnDocument: 'before', session },
    );
    if (!sale) throw new AppError('CANNOT_CANCEL', 'sale is already cancelled, has payments, returns, or has been dispatched', 409);
    if (sale.status === 'confirmed') {
      for (const l of sale.lines) {
        await applyMovement(session, { variant: l.variantId, locationId: sale.locationId, type: 'cancel_restore', quantity: l.quantity,
          ref: { kind: 'sale', id: sale._id, number: sale.number, lineId: l._id }, userId: user._id });
      }
      if (sale.retailerId) await Retailer.updateOne({ _id: sale.retailerId, balance: { $gte: sale.balanceDue } }, { $inc: { balance: -sale.balanceDue } }, { session });
    }
    await audit(session, user, 'sale.cancel', { kind: 'sale', id: sale._id, number: sale.number }, { locationId: sale.locationId, summary: reason });
    return { number: sale.number };
  });
}

module.exports = { createSale, approveCredit, cancelSale, mergeLines };
