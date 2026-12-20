// Retailer self-service (ABAC: a retailer only ever sees its own records).
const router = require('express').Router();
const { requirePermission } = require('../../middleware/auth');
const { ok } = require('../../utils/respond');
const ApiError = require('../../utils/ApiError');
const Retailer = require('../parties/retailer.model');
const Sale = require('../sales/sale.model');
const Payment = require('../payments/payment.model');
const Receipt = require('../receipts/receipt.model');
const { verifyCode } = require('../receipts/receipt.service');
const dispatch = require('../dispatch/dispatch.service');

router.get('/', requirePermission('account:own'), async (req, res) => {
  if (!req.user.retailerId) throw ApiError.forbidden('This login is not linked to a retailer.');
  const retailerId = req.user.retailerId;
  const [retailer, orders, payments, receipts, deliveries] = await Promise.all([
    Retailer.findById(retailerId).lean(),
    Sale.find({ retailerId }).sort({ createdAt: -1 }).limit(50).select('-lineItems.unitCost').lean(),
    Payment.find({ retailerId, status: { $in: ['completed', 'pending', 'refunded'] } }).sort({ createdAt: -1 }).limit(50).lean(),
    Receipt.find({ retailerId }).sort({ issuedAt: -1 }).limit(50).lean(),
    dispatch.historyForRetailer(retailerId),
  ]);
  const open = orders.filter((o) => o.status === 'completed' && o.balanceDue > 0).sort((a, b) => a.dueDate - b.dueDate);
  ok(res, {
    retailer: { _id: retailer._id, name: retailer.name, city: retailer.city, balance: retailer.balance, creditLimit: retailer.creditLimit, creditTermsDays: retailer.creditTermsDays },
    nextDue: open[0] ? { date: open[0].dueDate, number: open[0].number, amount: open[0].balanceDue } : null,
    orders: orders.map((o) => ({ _id: o._id, number: o.number, total: o.total, amountPaid: o.amountPaid, balanceDue: o.balanceDue, itemCount: o.itemCount, paymentStatus: o.paymentStatus, dispatchStatus: o.dispatchStatus, status: o.status, createdAt: o.createdAt, lineItems: o.lineItems })),
    // A refund (money paid back for a return) has a credit note, not a receipt. Without `kind` and the credit-note
    // number the apps showed refunds as "Pending" payments.
    payments: payments.map((p) => {
      const isRefund = p.kind === 'refund';
      const doc = receipts.find((r) => String(r.paymentId) === String(p._id) && r.type === (isRefund ? 'credit_note' : 'receipt'));
      return {
        _id: p._id, kind: isRefund ? 'refund' : 'payment', saleNumber: p.saleNumber, method: p.method, amount: p.amount, status: p.status, createdAt: p.createdAt,
        receiptNumber: isRefund ? undefined : doc?.number, creditNoteNumber: isRefund ? doc?.number : undefined,
      };
    }),
    receipts: receipts.map((r) => ({ ...r, verifyCode: verifyCode(r.signature), signature: undefined })),
    deliveries,
  });
});

module.exports = router;
