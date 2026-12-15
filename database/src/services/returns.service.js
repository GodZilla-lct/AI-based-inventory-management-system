'use strict';
const { Sale, SaleReturn, Retailer, Counter } = require('../models');
const { withTxn } = require('./tx');
const { applyMovement } = require('./inventory.service');
const { refundInTxn } = require('./payments.service');
const { audit } = require('./audit.service');
const { AppError, isDuplicateKey } = require('./errors');
const { recomputeSale, inc } = require('./money.pipeline');

/** Net price actually paid per piece for a line, after its share of the order discount (rounded down). */
function netUnit(sale, line) {
  const afterLineDisc = sale.subtotal - (sale.discountTotal - sale.orderDiscount);
  const share = afterLineDisc === 0 ? 0 : line.lineTotal * sale.orderDiscount / afterLineDisc;
  return Math.floor((line.lineTotal - share) / line.quantity);
}

/**
 * Processes a return in one transaction.
 *   input = { saleId, locationId, lines:[{ saleLineId, quantity, condition, reason }], refundMethod?, idempotencyKey }
 * - Each line: conditional decrement of sales.lines.returnableQty -> cannot return more than was sold,
 *   even if two staff process the same receipt at once.
 * - restockable items go back to stock (sale_return); damaged items do not.
 * - The value first reduces any unpaid balance (retailer credit); anything already paid beyond that is refunded
 *   with a refund payment + credit note. refundMethod 'credit_note' keeps it as store credit for retailers.
 */
async function processReturn(user, input) {
  const existing = await SaleReturn.findOne({ idempotencyKey: input.idempotencyKey }).lean();
  if (existing) return { saleReturn: existing, duplicate: true };
  try {
    return await withTxn(async (session) => {
      let sale = await Sale.findById(input.saleId).session(session).lean();
      if (!sale) throw new AppError('SALE_NOT_FOUND', 'sale not found', 404);
      if (!['confirmed', 'completed'].includes(sale.status)) throw new AppError('SALE_NOT_RETURNABLE', `sale is ${sale.status}`, 409);

      const lines = [];
      let value = 0;
      for (const r of input.lines) {
        const line = sale.lines.find((l) => String(l._id) === String(r.saleLineId));
        if (!line) throw new AppError('LINE_NOT_FOUND', 'line is not on this sale', 404);
        if (!Number.isSafeInteger(r.quantity) || r.quantity <= 0) throw new AppError('BAD_QUANTITY', 'return quantity must be positive');
        const upd = await Sale.updateOne(
          { _id: sale._id, lines: { $elemMatch: { _id: line._id, returnableQty: { $gte: r.quantity } } } },
          { $inc: { 'lines.$.returnableQty': -r.quantity, 'lines.$.returnedQty': r.quantity } },
          { session },
        );
        if (upd.modifiedCount === 0) throw new AppError('RETURN_EXCEEDS_SOLD', `cannot return ${r.quantity} of ${line.sku}: only ${line.returnableQty} left to return`, 409);
        const unitRefund = netUnit(sale, line);
        value += unitRefund * r.quantity;
        lines.push({ saleLineId: line._id, variantId: line.variantId, sku: line.sku, quantity: r.quantity, unitRefund, condition: r.condition, reason: r.reason });
        if (r.condition === 'restockable') {
          await applyMovement(session, { variant: line.variantId, locationId: input.locationId || sale.locationId, type: 'sale_return', quantity: r.quantity,
            ref: { kind: 'return', id: sale._id, number: sale.number, lineId: line._id }, userId: user._id, note: r.reason, occurredAt: input.returnedAt || new Date() });
        }
      }

      const reduceBalance = Math.min(sale.balanceDue - sale.amountPending, value);
      const refundAmount = value - Math.max(0, reduceBalance);
      sale = await Sale.findOneAndUpdate({ _id: sale._id }, [inc({ returnedAmount: value, amountRefunded: refundAmount }), ...recomputeSale], { returnDocument: 'after', session, updatePipeline: true });
      if (sale.retailerId && reduceBalance > 0) {
        await Retailer.updateOne({ _id: sale.retailerId }, [{ $set: { balance: { $max: [0, { $subtract: ['$balance', reduceBalance] }] } } }], { session, updatePipeline: true });
      }
      let refunds = [];
      if (refundAmount > 0) {
        refunds = await refundInTxn(session, user, sale, refundAmount, input.refundMethod);
        if (input.refundMethod === 'credit_note' && sale.retailerId) await Retailer.updateOne({ _id: sale.retailerId }, { $inc: { storeCredit: refundAmount } }, { session });
      }

      const number = await Counter.next('return', { session });
      const [saleReturn] = await SaleReturn.create([{
        number, saleId: sale._id, saleNumber: sale.number, locationId: input.locationId || sale.locationId, retailerId: sale.retailerId,
        lines, totalValue: value, refundMode: refundAmount === 0 ? 'reduce_balance' : (input.refundMethod === 'credit_note' ? 'store_credit' : 'cash_refund'),
        refundPaymentId: refunds[0] ? refunds[0].refund._id : null, creditNoteId: refunds[0] ? refunds[0].creditNote._id : null,
        idempotencyKey: input.idempotencyKey, returnedAt: input.returnedAt || new Date(), createdBy: user._id,
      }], { session });
      await audit(session, user, 'sale.return', { kind: 'sale_return', id: saleReturn._id, number }, { locationId: saleReturn.locationId, summary: `${sale.number} · ${lines.length} line(s) · PKR ${(value / 100).toLocaleString('en-PK')}` });
      return { saleReturn, refunds, sale, duplicate: false };
    });
  } catch (err) {
    if (isDuplicateKey(err, 'idempotencyKey')) return { saleReturn: await SaleReturn.findOne({ idempotencyKey: input.idempotencyKey }).lean(), duplicate: true };
    throw err;
  }
}

module.exports = { processReturn, netUnit };
