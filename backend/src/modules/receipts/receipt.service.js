const ApiError = require('../../utils/ApiError');
const { sign, safeEqual } = require('../../utils/hmac');
const { nextNumber } = require('../shared/counter.model');
const { paginate, pageMeta } = require('../../utils/pagination');
const { hasAllLocations } = require('../../middleware/scope');
const Receipt = require('./receipt.model');
const audit = require('../audit/audit.service');
const { runInTransaction } = require('../../utils/transaction');

// Fields covered by the HMAC. Changing any of them in the database makes verification fail.
const signedPayload = (r) => ({
  number: r.number, type: r.type, saleNumber: r.saleNumber, items: (r.items || []).map((i) => ({ name: i.name, sku: i.sku, quantity: i.quantity, unitPrice: i.unitPrice, lineTotal: i.lineTotal })),
  saleTotal: r.saleTotal, amount: r.amount, method: r.method, issuedAt: new Date(r.issuedAt).toISOString(),
  originalReceiptNumber: r.originalReceiptNumber || null, locationName: r.locationName || null, customerName: r.customerName || null,
});

const verifyCode = (signature) => `${signature.slice(0, 4)}-${signature.slice(4, 8)}`.toUpperCase();
const isGenuine = (r) => safeEqual(sign(signedPayload(r)), r.signature);

/**
 * What the StockSense digital seal prints: 'verified' only when the stored data still matches its HMAC.
 * It is a tamper-evident seal from this system, not a government stamp or an FBR e-invoice.
 */
const sealOf = (r, genuine = isGenuine(r)) => (genuine
  ? { status: 'verified', number: r.number, fingerprint: verifyCode(r.signature), issuedAt: r.issuedAt }
  : { status: 'void', number: r.number, fingerprint: null, issuedAt: null });

/** Issue inside the payment's transaction. The unique (paymentId, type) index blocks a second receipt. */
async function issue(session, { type, sale, payment, user, locationName, customerName, original, items }) {
  const number = await nextNumber(type === 'receipt' ? 'receipt' : 'credit_note', session);
  const data = {
    number, type, saleId: sale._id, saleNumber: sale.number, paymentId: payment._id, retailerId: sale.retailerId, locationId: sale.locationId,
    locationName, customerName,
    items: items || sale.lineItems.map((l) => ({ name: l.name, sku: l.sku, quantity: l.quantity, unitPrice: l.unitPrice, lineTotal: l.lineTotal })),
    saleTotal: sale.total, amount: payment.amount, method: payment.method,
    tendered: payment.tendered, change: payment.tendered ? payment.tendered - payment.amount : undefined,
    balanceAfter: sale.balanceDue, issuedAt: new Date(), issuedBy: user._id, issuedByName: user.name,
    originalReceiptId: original?._id, originalReceiptNumber: original?.number,
  };
  data.signature = sign(signedPayload(data));
  const [r] = await Receipt.create([data], { session });
  await audit.record(user, { action: `${type === 'receipt' ? 'receipt' : 'credit_note'}.issue`, entity: 'receipts', recordId: r._id, recordRef: `${number} · ${sale.number}`, summary: `PKR ${(payment.amount / 100).toLocaleString('en-PK')} · ${payment.method}` }, session);
  return r;
}

async function verify(number, actor) {
  const r = await Receipt.findOne({ number: String(number).toUpperCase() }).lean();
  let result;
  if (!r) {
    const asked = String(number).toUpperCase().slice(0, 32);
    result = { valid: false, reason: 'No receipt with this number.', seal: { status: 'void', number: asked, fingerprint: null, issuedAt: null } };
  } else {
    const valid = isGenuine(r);
    result = valid
      ? { valid: true, number: r.number, type: r.type, saleNumber: r.saleNumber, amount: r.amount, method: r.method, issuedAt: r.issuedAt, locationName: r.locationName, code: verifyCode(r.signature), seal: sealOf(r, true) }
      : { valid: false, number: r.number, reason: 'The receipt data does not match its StockSense digital seal. It may have been changed.', seal: sealOf(r, false) };
  }
  await runInTransaction((s) => audit.record(actor || { name: 'Public verify' }, { action: 'receipt.verify', entity: 'receipts', recordId: r?._id, recordRef: String(number), summary: result.valid ? 'valid signature' : `invalid: ${result.reason}` }, s));
  return result;
}

const present = (r) => ({ ...r, verifyCode: verifyCode(r.signature), seal: sealOf(r), signature: undefined });

function scopeFilter(user) {
  if (user.dataScope === 'own_retailer') return { retailerId: user.retailerId };
  if (!hasAllLocations(user)) return { locationId: { $in: user.locationIds } };
  return {};
}

async function list(user, query) {
  const { page, limit, skip } = paginate(query, { defaultLimit: 25 });
  const filter = { ...scopeFilter(user) };
  if (query.type) filter.type = query.type;
  if (query.saleId) filter.saleId = query.saleId;
  if (query.q) filter.$or = [{ number: String(query.q).toUpperCase() }, { saleNumber: String(query.q).toUpperCase() }];
  const [rows, total] = await Promise.all([Receipt.find(filter).sort({ issuedAt: -1 }).skip(skip).limit(limit).lean(), Receipt.countDocuments(filter)]);
  return { items: rows.map(present), meta: pageMeta(page, limit, total) };
}

async function get(user, idOrNumber) {
  const q = /^[a-f0-9]{24}$/i.test(idOrNumber) ? { _id: idOrNumber } : { number: String(idOrNumber).toUpperCase() };
  const r = await Receipt.findOne({ ...q, ...scopeFilter(user) }).lean();
  if (!r) throw ApiError.notFound('Receipt');
  return present(r);
}

module.exports = { issue, verify, list, get, signedPayload, verifyCode, sealOf };
