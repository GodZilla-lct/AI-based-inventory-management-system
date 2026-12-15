'use strict';
const crypto = require('crypto');
const { Receipt, Counter } = require('../models');
const { AppError } = require('./errors');

const SECRET = () => {
  const s = process.env.RECEIPT_HMAC_SECRET;
  if (!s || s.length < 32) throw new AppError('CONFIG', 'RECEIPT_HMAC_SECRET must be set (32+ chars)', 500);
  return s;
};

/** Deterministic JSON: sorted keys, dates as ISO strings, so the same data always gives the same signature. */
function canonical(value) {
  if (value === null || value === undefined) return 'null';
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object') {
    if (typeof value.toHexString === 'function') return JSON.stringify(value.toHexString());
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
const sign = (payload) => crypto.createHmac('sha256', SECRET()).update(canonical(payload)).digest('hex');

/** Issues a receipt (or credit note) inside the payment's transaction. Unique index (paymentId, type) blocks duplicates. */
async function issueReceipt(session, { type, sale, payment, user, locationName, partyName, originalReceiptId = null, balanceAfter }) {
  const number = await Counter.next(type === 'receipt' ? 'receipt' : 'credit_note', { session });
  const issuedAt = new Date();
  const signedPayload = {
    number, type, saleNumber: sale.number, paymentNumber: payment.number, issuedAt,
    locationName, partyName: partyName || 'Walk-in customer', method: payment.method,
    items: sale.lines.map((l) => ({ sku: l.sku, name: l.productName, size: l.size, color: l.color, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, lineTotal: l.lineTotal })),
    saleTotal: sale.total, amount: payment.amount, balanceAfter, issuedByName: user.name,
  };
  const [receipt] = await Receipt.create([{
    number, type, saleId: sale._id, saleNumber: sale.number, paymentId: payment._id, originalReceiptId,
    locationId: sale.locationId, retailerId: sale.retailerId, signedPayload, amount: payment.amount,
    signature: sign(signedPayload), issuedAt, issuedBy: user._id, createdBy: user._id,
  }], { session });
  return receipt;
}

/** Recomputes the HMAC from the stored (or presented) payload. Timing-safe compare. */
function verifyReceipt(receiptLike) {
  const payload = receiptLike.signedPayload && receiptLike.signedPayload.toObject ? receiptLike.signedPayload.toObject() : receiptLike.signedPayload;
  const expected = Buffer.from(sign(payload), 'hex');
  const given = Buffer.from(String(receiptLike.signature || ''), 'hex');
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

module.exports = { issueReceipt, verifyReceipt, canonical };
