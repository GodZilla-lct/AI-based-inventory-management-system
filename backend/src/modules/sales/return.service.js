const crypto = require('crypto');
const ApiError = require('../../utils/ApiError');
const { runInTransaction } = require('../../utils/transaction');
const { paginate, pageMeta } = require('../../utils/pagination');
const { hasAllLocations } = require('../../middleware/scope');
const { nextNumber } = require('../shared/counter.model');
const Sale = require('./sale.model');
const SaleReturn = require('./saleReturn.model');
const Payment = require('../payments/payment.model');
const Receipt = require('../receipts/receipt.model');
const Retailer = require('../parties/retailer.model');
const Location = require('../inventory/location.model');
const inventory = require('../inventory/inventory.service');
const payments = require('../payments/payment.service');
const receipts = require('../receipts/receipt.service');
const audit = require('../audit/audit.service');

const pkr = (p) => `PKR ${(p / 100).toLocaleString('en-PK')}`;

/** What the customer actually paid per piece on a line, after its share of the order discount (rounded down). */
function netUnit(sale, line) {
  const share = sale.subtotal > 0 ? Math.floor((line.lineTotal * (sale.discount || 0)) / sale.subtotal) : 0;
  return Math.floor((line.lineTotal - share) / line.quantity);
}

/**
 * POST /sales/:id/returns
 *   body = { lines:[{ lineIndex, quantity, condition:'restockable'|'damaged', reason }], refundMethod?, idempotencyKey? }
 * One transaction:
 *  1. each line: conditional decrement of lineItems.N.returnableQty (>= qty), so nothing can be returned twice,
 *     even if two staff process the same receipt at the same moment
 *  2. restockable pieces go back to stock with a sale_return movement; damaged pieces do not
 *  3. the value first cancels money still owed (retailer credit); any rest is paid back with a refund
 *     payment and a signed credit note. The original receipt never changes.
 */
async function processReturn(user, saleId, input) {
  const key = input.idempotencyKey || crypto.randomUUID();
  const dup = await SaleReturn.findOne({ idempotencyKey: key }).lean();
  if (dup) return { saleReturn: dup, duplicate: true };

  const s0 = await Sale.findById(saleId).lean();
  if (!s0) throw ApiError.notFound('Sale');
  payments.assertSaleAccess(user, s0);
  if (s0.status !== 'completed') throw ApiError.conflict('SALE_NOT_RETURNABLE', 'A cancelled sale cannot have returns.');

  try {
    return await runInTransaction(async (session) => {
      const sale = await Sale.findById(saleId).session(session).lean();
      const lines = [];
      let value = 0;
      const seen = new Set();
      for (const r of input.lines) {
        const line = sale.lineItems[r.lineIndex];
        if (!line) throw ApiError.badRequest('LINE_NOT_FOUND', 'That item is not on this sale.');
        if (seen.has(r.lineIndex)) throw ApiError.badRequest('DUPLICATE_LINE', 'Each item can appear once per return.');
        seen.add(r.lineIndex);
        const upd = await Sale.updateOne(
          { _id: sale._id, status: 'completed', [`lineItems.${r.lineIndex}.returnableQty`]: { $gte: r.quantity } },
          { $inc: { [`lineItems.${r.lineIndex}.returnableQty`]: -r.quantity, [`lineItems.${r.lineIndex}.returnedQty`]: r.quantity } },
          { session },
        );
        if (upd.modifiedCount === 0) {
          throw ApiError.conflict('RETURN_EXCEEDS_SOLD', `Only ${line.returnableQty ?? line.quantity} of ${line.sku} can still be returned.`, { lineIndex: r.lineIndex, available: line.returnableQty });
        }
        const unitRefund = netUnit(sale, line);
        value += unitRefund * r.quantity;
        lines.push({ lineIndex: r.lineIndex, variantId: line.variantId, sku: line.sku, name: line.name, quantity: r.quantity, unitRefund, condition: r.condition, reason: r.reason });
        if (r.condition === 'restockable') {
          await inventory.move(session, {
            variantId: line.variantId, productId: line.productId, locationId: sale.locationId, delta: r.quantity, type: 'sale_return',
            reason: r.reason || 'Customer return', reference: { kind: 'return', id: sale._id, number: sale.number }, userId: user._id,
          });
        }
      }

      // If this return closes out the whole sale, return exactly what is left so rounding never strands a few paisa.
      const after = await Sale.findById(sale._id).session(session).lean();
      if (after.lineItems.every((l) => l.returnableQty === 0)) value = sale.total - (sale.returnedAmount || 0);

      const balanceReduced = Math.max(0, Math.min(sale.balanceDue - sale.amountPending, value));
      const refundAmount = value - balanceReduced;
      if (refundAmount > sale.amountPaid) {
        throw ApiError.conflict('PENDING_PAYMENT', 'A payment on this sale is still pending. Confirm or fail it before this return.');
      }
      const updated = await Sale.findOneAndUpdate(
        { _id: sale._id, balanceDue: { $gte: balanceReduced }, amountPaid: { $gte: refundAmount } },
        { $inc: { returnedAmount: value, balanceDue: -balanceReduced, amountPaid: -refundAmount, amountRefunded: refundAmount } },
        { returnDocument: 'after', session },
      );
      if (!updated) throw ApiError.conflict('SALE_CHANGED', 'This sale changed while the return was being saved. Try again.');
      if (sale.retailerId && balanceReduced > 0) {
        await Retailer.updateOne({ _id: sale.retailerId }, [{ $set: { balance: { $max: [0, { $subtract: ['$balance', balanceReduced] }] } } }], { session, updatePipeline: true });
      }
      const fresh = await payments.refreshPaymentStatus(session, sale._id);

      const number = await nextNumber('return', session);
      let refundPayment = null;
      let creditNote = null;
      if (refundAmount > 0) {
        const method = input.refundMethod || 'cash';
        [refundPayment] = await Payment.create([{
          kind: 'refund', saleId: sale._id, saleNumber: sale.number, retailerId: sale.retailerId, locationId: sale.locationId, method, amount: refundAmount,
          status: 'completed', idempotencyKey: `${key}:refund`, reference: number, completedAt: new Date(), recordedBy: user._id,
          statusHistory: [{ status: 'completed', at: new Date(), by: user._id, note: `Refund for return ${number}` }],
        }], { session });
        const [loc, ret, original] = await Promise.all([
          Location.findById(sale.locationId).session(session).lean(),
          sale.retailerId ? Retailer.findById(sale.retailerId).session(session).lean() : null,
          Receipt.findOne({ saleId: sale._id, type: 'receipt' }).sort({ issuedAt: 1 }).session(session).lean(),
        ]);
        creditNote = await receipts.issue(session, {
          type: 'credit_note', sale: fresh, payment: refundPayment, user, original, locationName: loc?.name, customerName: ret?.name || 'Walk-in customer',
          items: lines.map((l) => ({ name: l.name, sku: l.sku, quantity: l.quantity, unitPrice: l.unitRefund, lineTotal: l.unitRefund * l.quantity })),
        });
      }

      const [saleReturn] = await SaleReturn.create([{
        number, saleId: sale._id, saleNumber: sale.number, channel: sale.channel, locationId: sale.locationId, retailerId: sale.retailerId,
        lines, totalValue: value, balanceReduced, refundAmount,
        refundMode: refundAmount === 0 ? 'reduce_balance' : balanceReduced === 0 ? 'refund' : 'mixed',
        refundMethod: refundPayment?.method, refundPaymentId: refundPayment?._id, creditNoteId: creditNote?._id, creditNoteNumber: creditNote?.number,
        idempotencyKey: key, createdBy: user._id,
      }], { session });
      await audit.record(user, {
        action: 'sale.return', entity: 'sale_returns', recordId: saleReturn._id,
        recordRef: `${number} · ${sale.number}`,
        summary: `${lines.reduce((n, l) => n + l.quantity, 0)} pcs · ${pkr(value)}${refundAmount ? ` · refunded ${pkr(refundAmount)} (${creditNote.number})` : ''}${balanceReduced ? ` · balance -${pkr(balanceReduced)}` : ''}`,
      }, session);
      return { saleReturn, creditNote: creditNote && { ...creditNote.toObject(), verifyCode: receipts.verifyCode(creditNote.signature), signature: undefined }, sale: fresh, duplicate: false };
    });
  } catch (err) {
    if (err?.code === 11000 && /idempotencyKey/.test(err.message)) {
      const again = await SaleReturn.findOne({ idempotencyKey: key }).lean();
      if (again) return { saleReturn: again, duplicate: true };
    }
    throw err;
  }
}

async function list(user, query) {
  const { page, limit, skip } = paginate(query, { defaultLimit: 25 });
  const filter = {};
  if (user.dataScope === 'own_retailer') filter.retailerId = user.retailerId;
  else if (!hasAllLocations(user)) filter.locationId = { $in: user.locationIds };
  if (query.saleId) filter.saleId = query.saleId;
  const [rows, total] = await Promise.all([
    SaleReturn.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('createdBy', 'name').lean(),
    SaleReturn.countDocuments(filter),
  ]);
  return { items: rows.map((r) => ({ ...r, createdByName: r.createdBy?.name, createdBy: r.createdBy?._id })), meta: pageMeta(page, limit, total) };
}

module.exports = { processReturn, list, netUnit };
