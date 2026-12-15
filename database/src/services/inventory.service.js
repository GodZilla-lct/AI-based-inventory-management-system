'use strict';
const { Types } = require('mongoose');
const { StockLevel, StockMovement, Variant } = require('../models');
const { MOVEMENT_TYPES } = require('../config/enums');
const { AppError } = require('./errors');

/**
 * The ONLY function that changes stock. Must be called inside a transaction.
 * One pipeline update changes quantity, recomputes isLow and links the movement, guarded by
 * { quantity: { $gte: n } } for stock-outs, so stock can never go negative even under concurrency.
 */
async function applyMovement(session, { variant, locationId, type, quantity, ref, reason = null, note, unitCost = null, userId, occurredAt = new Date() }) {
  if (!(type in MOVEMENT_TYPES)) throw new AppError('BAD_MOVEMENT_TYPE', `unknown movement type ${type}`);
  if (!Number.isSafeInteger(quantity) || quantity === 0) throw new AppError('BAD_QUANTITY', 'quantity must be a non-zero whole number');
  const v = variant.minStock !== undefined ? variant : await Variant.findById(variant).session(session).lean();
  if (!v) throw new AppError('VARIANT_NOT_FOUND', 'variant not found', 404);

  const movementId = new Types.ObjectId();
  const filter = { variantId: v._id, locationId };
  if (quantity < 0) filter.quantity = { $gte: -quantity };

  const level = await StockLevel.findOneAndUpdate(filter, [
    { $set: {
      productId: { $ifNull: ['$productId', v.productId] },
      quantity: { $add: [{ $ifNull: ['$quantity', 0] }, quantity] },
      reserved: { $ifNull: ['$reserved', 0] },
      minStock: { $ifNull: ['$minStock', null] },
      lastMovementId: movementId,
      lastMovementAt: occurredAt,
      createdAt: { $ifNull: ['$createdAt', '$$NOW'] },
      updatedAt: '$$NOW',
    } },
    { $set: { isLow: { $lte: ['$quantity', { $ifNull: ['$minStock', v.minStock] }] } } },
  ], { returnDocument: 'after', upsert: quantity > 0, session, updatePipeline: true });

  if (!level) {
    const current = await StockLevel.findOne({ variantId: v._id, locationId }).session(session).lean();
    throw new AppError('INSUFFICIENT_STOCK', `only ${current ? current.quantity : 0} of ${v.sku} available`, 409, {
      variantId: v._id, sku: v.sku, locationId, available: current ? current.quantity : 0, requested: -quantity,
    });
  }

  const [movement] = await StockMovement.create([{
    _id: movementId, variantId: v._id, productId: v.productId, locationId, type, quantity,
    balanceAfter: level.quantity, reason, note, ref, unitCost, occurredAt, createdBy: userId,
  }], { session });

  const wasLow = level.quantity - quantity <= (level.minStock ?? v.minStock);
  return { level, movement, becameLow: level.isLow && !wasLow, variant: v };
}

/** Manual adjustment from the Stock screen (Adjust stock panel). */
async function adjustStock(session, user, { variantId, locationId, quantity, reason, note }) {
  const type = quantity > 0 ? 'adjustment_in' : 'adjustment_out';
  return applyMovement(session, {
    variant: variantId, locationId, type, quantity, reason, note,
    ref: { kind: 'adjustment', id: null, number: null, lineId: null }, userId: user._id,
  });
}

module.exports = { applyMovement, adjustStock };

/* ---------- transfers: warehouse -> shop ---------- */
const { StockTransfer, Counter } = require('../models');
const { audit } = require('./audit.service');

/** Creates a transfer and dispatches it at once (transfer_out at source). Stock is "in transit" until received. */
async function dispatchTransfer(session, user, { fromLocationId, toLocationId, lines, note, occurredAt = new Date() }) {
  const number = await Counter.next('transfer', { session });
  const variants = await Variant.find({ _id: { $in: lines.map((l) => l.variantId) } }).session(session).lean();
  const byId = new Map(variants.map((v) => [String(v._id), v]));
  const [tr] = await StockTransfer.create([{
    number, fromLocationId, toLocationId, status: 'in_transit', dispatchedAt: occurredAt, dispatchedBy: user._id, note,
    lines: lines.map((l) => ({ variantId: l.variantId, sku: byId.get(String(l.variantId)).sku, quantity: l.quantity, receivedQty: 0 })),
    createdBy: user._id,
  }], { session });
  for (const l of tr.lines) {
    await applyMovement(session, { variant: byId.get(String(l.variantId)), locationId: fromLocationId, type: 'transfer_out', quantity: -l.quantity,
      ref: { kind: 'transfer', id: tr._id, number, lineId: l._id }, userId: user._id, occurredAt });
  }
  await audit(session, user, 'stock.transfer_dispatch', { kind: 'stock_transfer', id: tr._id, number }, { locationId: fromLocationId });
  return tr;
}

/** Receives an in-transit transfer. received = { lineId: qty }; missing lines default to the full quantity. */
async function receiveTransfer(session, user, transferId, received = {}, occurredAt = new Date()) {
  const tr = await StockTransfer.findOneAndUpdate({ _id: transferId, status: 'in_transit' }, { $set: { status: 'received' } }, { returnDocument: 'after', session });
  if (!tr) throw new AppError('TRANSFER_NOT_IN_TRANSIT', 'transfer is not in transit', 409);
  let short = false;
  for (const l of tr.lines) {
    const q = received[String(l._id)] ?? l.quantity;
    if (q > l.quantity || q < 0) throw new AppError('BAD_RECEIVED_QTY', `received quantity for ${l.sku} is invalid`);
    if (q < l.quantity) short = true;
    l.receivedQty = q;
    if (q > 0) {
      await applyMovement(session, { variant: l.variantId, locationId: tr.toLocationId, type: 'transfer_in', quantity: q,
        ref: { kind: 'transfer', id: tr._id, number: tr.number, lineId: l._id }, userId: user._id, occurredAt });
    }
  }
  tr.status = short ? 'partially_received' : 'received';
  tr.receivedAt = occurredAt; tr.receivedBy = user._id;
  await tr.save({ session });
  await audit(session, user, 'stock.transfer_receive', { kind: 'stock_transfer', id: tr._id, number: tr.number }, { locationId: tr.toLocationId, summary: short ? 'short delivery' : undefined });
  return tr;
}

module.exports.dispatchTransfer = dispatchTransfer;
module.exports.receiveTransfer = receiveTransfer;
