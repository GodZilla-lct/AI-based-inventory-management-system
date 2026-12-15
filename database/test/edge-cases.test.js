'use strict';
/**
 * Edge-case tests against a real MongoDB replica set (transactions need one).
 *   MONGO_URI="mongodb://127.0.0.1:27017/inventory_test?replicaSet=rs0" node --test test/
 * Covers the TRD's required payment + receipt tests and the extra exception cases in the design doc.
 */
process.env.RECEIPT_HMAC_SECRET = process.env.RECEIPT_HMAC_SECRET || 'test-secret-test-secret-test-secret-123456';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const M = require('../src/models');
const { setup } = require('../src/db/setup');
const { DEFAULT_ROLES } = require('../src/config/permissions');
const { withTxn } = require('../src/services/tx');
const { applyMovement } = require('../src/services/inventory.service');
const { createSale, approveCredit, cancelSale } = require('../src/services/sales.service');
const { recordPayment, confirmPayment, failPayment } = require('../src/services/payments.service');
const { processReturn } = require('../src/services/returns.service');
const { verifyReceipt } = require('../src/services/receipts.service');
const { reconcile } = require('../src/services/reconcile.job');

const URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/inventory_test?replicaSet=rs0';
const F = {}; // fixtures
const key = () => randomUUID();
const code = (e) => e && e.code;

async function stockOf(variant, location) {
  const l = await M.StockLevel.findOne({ variantId: variant._id, locationId: location._id }).lean();
  return l ? l.quantity : 0;
}
async function receive(variant, location, qty) {
  await withTxn((s) => applyMovement(s, { variant, locationId: location._id, type: 'opening', quantity: qty, ref: { kind: 'opening' }, userId: F.admin._id }));
}
async function newVariant(sku, minStock = 2) {
  return M.Variant.create({ productId: F.product._id, sku, size: sku.split('-')[2], color: { name: sku.split('-')[3] }, sellingPrice: 349000, wholesalePrice: 265000,
    costPrice: 182000, minStock, productName: F.product.name, styleCode: F.product.styleCode });
}

before(async () => {
  await mongoose.connect(URI, { autoCreate: false, autoIndex: false });
  await mongoose.connection.db.dropDatabase();
  await setup({ log: () => {} });
  const roles = await M.Role.insertMany(DEFAULT_ROLES.map((r) => ({ ...r, isSystem: true })));
  const role = (k) => roles.find((r) => r.key === k);
  [F.wh, F.shop] = await M.Location.insertMany([
    { code: 'WH', name: 'Main warehouse', type: 'warehouse', address: { city: 'Gujrat' } },
    { code: 'GRT', name: 'Gujrat shop', type: 'shop', address: { city: 'Gujrat' } },
  ]);
  F.admin = await M.User.create({ name: 'Ayesha', email: 'admin@test.pk', passwordHash: 'x', roleId: role('admin')._id, roleKey: 'admin' });
  F.sales = await M.User.create({ name: 'Usman', email: 'usman@test.pk', passwordHash: 'x', roleId: role('salesperson')._id, roleKey: 'salesperson', locationIds: [F.shop._id] });
  F.mgr = await M.User.create({ name: 'Sara', email: 'sara@test.pk', passwordHash: 'x', roleId: role('shop_manager')._id, roleKey: 'shop_manager', locationIds: [F.shop._id] });
  const cat = await M.Category.create({ name: 'Kurta', slug: 'kurta' });
  F.product = await M.Product.create({ styleCode: 'LK-PR', name: 'Lawn Kurta, Printed', categoryId: cat._id, gender: 'women', season: 'summer', status: 'active' });
  F.v1 = await newVariant('LK-PR-M-IND');
  F.v2 = await newVariant('LK-PR-L-MRN');
  F.retailer = await M.Retailer.create({ code: 'RT-0001', businessName: 'Al-Noor Garments', phone: '0300-1234567', address: { city: 'Sialkot' }, creditLimit: 80000000, creditTermsDays: 30 });
  await receive(F.v1, F.shop, 20);
  await receive(F.v2, F.shop, 5);
  await receive(F.v1, F.wh, 500);
  await receive(F.v2, F.wh, 500);
});
after(async () => { await mongoose.disconnect(); });

const shopSale = (lines, extra = {}) => {
  const total = lines.reduce((s, l) => s + l.quantity * 349000 - (l.discount || 0), 0);
  return createSale(F.sales, { channel: 'shop', locationId: F.shop._id, lines, idempotencyKey: key(), payment: { method: 'cash', amount: total, idempotencyKey: key() }, ...extra });
};

test('shop sale: stock, ledger, signed receipt and audit in one transaction', async () => {
  const before = await stockOf(F.v1, F.shop);
  const { sale, receipt } = await shopSale([{ variantId: F.v1._id, quantity: 2 }]);
  assert.equal(sale.paymentStatus, 'paid');
  assert.equal(sale.status, 'completed');
  assert.equal(await stockOf(F.v1, F.shop), before - 2);
  const mv = await M.StockMovement.findOne({ 'ref.id': sale._id }).lean();
  assert.equal(mv.quantity, -2);
  assert.equal(mv.balanceAfter, before - 2);
  assert.match(receipt.number, /^R-\d{5}$/);
  assert.ok(verifyReceipt((await M.Receipt.findById(receipt._id).lean())));
  assert.ok(await M.AuditLog.findOne({ action: 'sale.create', 'entity.id': sale._id }));
});

test('duplicate items on a till are merged into one line', async () => {
  const { sale } = await shopSale([{ variantId: F.v1._id, quantity: 1 }, { variantId: F.v1._id, quantity: 1 }]);
  assert.equal(sale.lines.length, 1);
  assert.equal(sale.lines[0].quantity, 2);
});

test('oversell is rejected and nothing is written', async () => {
  const before = { stock: await stockOf(F.v2, F.shop), sales: await M.Sale.countDocuments(), receipts: await M.Counter.findById('receipt').lean() };
  await assert.rejects(shopSale([{ variantId: F.v2._id, quantity: 99 }]), (e) => code(e) === 'INSUFFICIENT_STOCK');
  assert.equal(await stockOf(F.v2, F.shop), before.stock);
  assert.equal(await M.Sale.countDocuments(), before.sales);
  assert.equal((await M.Counter.findById('receipt').lean()).seq, before.receipts.seq); // no number burned
});

test('forced failure mid-transaction (2nd line short) rolls back the 1st line too', async () => {
  const s1 = await stockOf(F.v1, F.shop);
  await assert.rejects(shopSale([{ variantId: F.v1._id, quantity: 1 }, { variantId: F.v2._id, quantity: 999 }]), (e) => code(e) === 'INSUFFICIENT_STOCK');
  assert.equal(await stockOf(F.v1, F.shop), s1);
});

test('two people sell the last unit at the same time: exactly one succeeds', async () => {
  const v = await newVariant('LK-PR-S-IVR');
  await receive(v, F.shop, 1);
  const results = await Promise.allSettled([shopSale([{ variantId: v._id, quantity: 1 }]), shopSale([{ variantId: v._id, quantity: 1 }])]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(code(results.find((r) => r.status === 'rejected').reason), 'INSUFFICIENT_STOCK');
  assert.equal(await stockOf(v, F.shop), 0);
  assert.equal((await M.StockLevel.findOne({ variantId: v._id }).lean()).isLow, true);
});

test('double-submitted sale (same idempotency key) creates one sale', async () => {
  const k = key();
  const input = { channel: 'shop', locationId: F.shop._id, lines: [{ variantId: F.v1._id, quantity: 1 }], idempotencyKey: k, payment: { method: 'cash', amount: 349000, idempotencyKey: key() } };
  const [a, b] = await Promise.all([createSale(F.sales, input), createSale(F.sales, { ...input, payment: { ...input.payment, idempotencyKey: key() } })]);
  assert.equal(String(a.sale._id), String(b.sale._id));
  assert.equal(await M.Sale.countDocuments({ idempotencyKey: k }), 1);
});

test('shop sale must be paid in full', async () => {
  await assert.rejects(createSale(F.sales, { channel: 'shop', locationId: F.shop._id, lines: [{ variantId: F.v1._id, quantity: 1 }], idempotencyKey: key(), payment: { method: 'cash', amount: 100, idempotencyKey: key() } }),
    (e) => code(e) === 'SHOP_SALE_UNPAID');
});

test('retailer order: partial payments, overpayment blocked, balance tracked', async () => {
  const { sale } = await createSale(F.admin, { channel: 'retailer', locationId: F.wh._id, retailerId: F.retailer._id, lines: [{ variantId: F.v1._id, quantity: 10 }], idempotencyKey: key() });
  assert.equal(sale.total, 2650000);
  assert.equal(sale.paymentStatus, 'unpaid');
  assert.equal((await M.Retailer.findById(F.retailer._id).lean()).balance, 2650000);
  const p1 = await recordPayment(F.admin, sale._id, { method: 'cash', amount: 1000000, idempotencyKey: key() });
  assert.ok(p1.receipt);
  let s = await M.Sale.findById(sale._id).lean();
  assert.equal(s.paymentStatus, 'partial');
  assert.equal(s.balanceDue, 1650000);
  await assert.rejects(recordPayment(F.admin, sale._id, { method: 'cash', amount: 1650001, idempotencyKey: key() }), (e) => code(e) === 'OVERPAYMENT');
  // two clerks record the remaining balance at the same moment: only one goes through
  const r = await Promise.allSettled([1, 2].map(() => recordPayment(F.admin, sale._id, { method: 'cash', amount: 1650000, idempotencyKey: key() })));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  s = await M.Sale.findById(sale._id).lean();
  assert.equal(s.paymentStatus, 'paid');
  assert.equal(s.balanceDue, 0);
  assert.equal((await M.Retailer.findById(F.retailer._id).lean()).balance, 0);
  F.paidRetailerSale = s;
});

test('duplicate payment request (same idempotency key) records one payment', async () => {
  const { sale } = await createSale(F.admin, { channel: 'retailer', locationId: F.wh._id, retailerId: F.retailer._id, lines: [{ variantId: F.v2._id, quantity: 4 }], idempotencyKey: key() });
  const k = key();
  const [a, b] = await Promise.all([1, 2].map(() => recordPayment(F.admin, sale._id, { method: 'cash', amount: 500000, idempotencyKey: k })));
  assert.equal(String(a.payment._id), String(b.payment._id));
  assert.equal(await M.Payment.countDocuments({ idempotencyKey: k }), 1);
  assert.equal((await M.Sale.findById(sale._id).lean()).amountPaid, 500000);
  F.openRetailerSale = sale;
});

test('COD: pending until confirmed; duplicate confirmation ignored, one receipt', async () => {
  const sale = F.openRetailerSale;
  const { payment } = await recordPayment(F.admin, sale._id, { method: 'cod', amount: 200000, idempotencyKey: key() });
  assert.equal(payment.status, 'pending');
  assert.equal((await M.Sale.findById(sale._id).lean()).amountPending, 200000);
  const [c1, c2] = await Promise.allSettled([confirmPayment(F.admin, payment._id), confirmPayment(F.admin, payment._id)]);
  const ok = [c1, c2].filter((r) => r.status === 'fulfilled').map((r) => r.value);
  assert.ok(ok.length >= 1);
  assert.equal(await M.Receipt.countDocuments({ paymentId: payment._id }), 1);
  const s = await M.Sale.findById(sale._id).lean();
  assert.equal(s.amountPending, 0);
  assert.equal(s.amountPaid, 700000);
});

test('invalid payment status transition is rejected', async () => {
  const sale = F.openRetailerSale;
  const { payment } = await recordPayment(F.admin, sale._id, { method: 'bank_transfer', amount: 1000, idempotencyKey: key() });
  await failPayment(F.admin, payment._id, 'slip not found');
  await assert.rejects(confirmPayment(F.admin, payment._id), (e) => code(e) === 'INVALID_TRANSITION');
  assert.equal(M.Payment.canTransition('completed', 'pending'), false);
  assert.equal((await M.Sale.findById(sale._id).lean()).amountPending, 0);
});

test('order over the credit limit waits for approval and takes no stock until approved', async () => {
  await M.Retailer.updateOne({ _id: F.retailer._id }, { $set: { creditLimit: 3000000 } });
  const before = await stockOf(F.v1, F.wh);
  const { sale } = await createSale(F.admin, { channel: 'retailer', locationId: F.wh._id, retailerId: F.retailer._id, lines: [{ variantId: F.v1._id, quantity: 20 }], idempotencyKey: key() });
  assert.equal(sale.status, 'pending_approval');
  assert.equal(await stockOf(F.v1, F.wh), before);
  await assert.rejects(recordPayment(F.admin, sale._id, { method: 'cash', amount: 1000, idempotencyKey: key() }), (e) => code(e) === 'SALE_NOT_PAYABLE');
  await approveCredit(F.admin, sale._id, 'Long-standing customer');
  assert.equal(await stockOf(F.v1, F.wh), before - 20);
  await M.Retailer.updateOne({ _id: F.retailer._id }, { $set: { creditLimit: 80000000 } });
});

test('returns: cannot return more than sold, even concurrently', async () => {
  const { sale } = await shopSale([{ variantId: F.v1._id, quantity: 3 }]);
  const lineId = sale.lines[0]._id;
  await assert.rejects(processReturn(F.mgr, { saleId: sale._id, lines: [{ saleLineId: lineId, quantity: 4, condition: 'restockable' }], idempotencyKey: key() }), (e) => code(e) === 'RETURN_EXCEEDS_SOLD');
  const r = await Promise.allSettled([1, 2].map(() => processReturn(F.mgr, { saleId: sale._id, lines: [{ saleLineId: lineId, quantity: 2, condition: 'restockable' }], idempotencyKey: key() })));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  const s = await M.Sale.findById(sale._id).lean();
  assert.equal(s.lines[0].returnedQty, 2);
  assert.equal(s.returnStatus, 'partial');
});

test('refund creates a credit note and leaves the original receipt unchanged', async () => {
  const { sale, receipt } = await shopSale([{ variantId: F.v1._id, quantity: 2 }]);
  const original = await M.Receipt.findById(receipt._id).lean();
  const before = await stockOf(F.v1, F.shop);
  const { refunds, sale: after } = await processReturn(F.mgr, { saleId: sale._id, lines: [{ saleLineId: sale.lines[0]._id, quantity: 1, condition: 'restockable', reason: 'size too small' }], idempotencyKey: key() });
  assert.equal(refunds.length, 1);
  assert.match(refunds[0].creditNote.number, /^CN-/);
  assert.equal(String(refunds[0].creditNote.originalReceiptId), String(receipt._id));
  assert.deepEqual(await M.Receipt.findById(receipt._id).lean(), original);
  assert.equal(await stockOf(F.v1, F.shop), before + 1);
  assert.equal(after.paymentStatus, 'partially_refunded');
  assert.equal(after.balanceDue, 0);
  const orig = await M.Payment.findById(receipt.paymentId).lean();
  assert.equal(orig.status, 'partially_refunded');
});

test('damaged return is not restocked; retailer return reduces balance before refunding', async () => {
  const { sale } = await createSale(F.admin, { channel: 'retailer', locationId: F.wh._id, retailerId: F.retailer._id, lines: [{ variantId: F.v2._id, quantity: 10 }], idempotencyKey: key() });
  await recordPayment(F.admin, sale._id, { method: 'cash', amount: 1000000, idempotencyKey: key() }); // owes 1,650,000
  const wh = await stockOf(F.v2, F.wh);
  const bal = (await M.Retailer.findById(F.retailer._id).lean()).balance;
  const { refunds, sale: s } = await processReturn(F.admin, { saleId: sale._id, lines: [{ saleLineId: sale.lines[0]._id, quantity: 2, condition: 'damaged' }], idempotencyKey: key() });
  assert.equal(refunds.length, 0);
  assert.equal(await stockOf(F.v2, F.wh), wh);
  assert.equal(s.balanceDue, 1650000 - 530000);
  assert.equal((await M.Retailer.findById(F.retailer._id).lean()).balance, bal - 530000);
});

test('a tampered receipt fails verification', async () => {
  const r = await M.Receipt.findOne({ type: 'receipt' }).lean();
  assert.ok(verifyReceipt(r));
  const forged = structuredClone(r);
  forged.signedPayload.amount += 100;
  assert.equal(verifyReceipt(forged), false);
});

test('receipt numbers stay unique under concurrent payments', async () => {
  const results = await Promise.all(Array.from({ length: 8 }, () => shopSale([{ variantId: F.v1._id, quantity: 1 }])));
  const numbers = results.map((r) => r.receipt.number);
  assert.equal(new Set(numbers).size, numbers.length);
});

test('cancel restores stock; cannot cancel a sale with money received', async () => {
  const { sale } = await createSale(F.admin, { channel: 'retailer', locationId: F.wh._id, retailerId: F.retailer._id, lines: [{ variantId: F.v1._id, quantity: 5 }], idempotencyKey: key() });
  const after = await stockOf(F.v1, F.wh);
  await cancelSale(F.admin, sale._id, 'retailer changed mind');
  assert.equal(await stockOf(F.v1, F.wh), after + 5);
  await assert.rejects(cancelSale(F.admin, F.paidRetailerSale._id, 'x'), (e) => code(e) === 'CANNOT_CANCEL');
});

test('ledger, audit log and receipts are append-only', async () => {
  await assert.rejects(M.StockMovement.updateOne({}, { $set: { quantity: 1 } }), (e) => code(e) === 'IMMUTABLE_COLLECTION');
  await assert.rejects(M.AuditLog.deleteMany({}), (e) => code(e) === 'IMMUTABLE_COLLECTION');
  await assert.rejects(M.Receipt.updateOne({}, { $set: { amount: 1 } }), (e) => code(e) === 'IMMUTABLE_COLLECTION');
});

test('database validators reject bad writes that bypass Mongoose', async () => {
  const raw = mongoose.connection.db;
  await assert.rejects(raw.collection('stock_levels').updateOne({ variantId: F.v1._id, locationId: F.shop._id }, { $set: { quantity: -1 } }), (e) => e.code === 121);
  await assert.rejects(raw.collection('sales').updateOne({ _id: F.paidRetailerSale._id }, { $set: { balanceDue: 5 } }), (e) => e.code === 121);
  await assert.rejects(raw.collection('stock_movements').insertOne({ variantId: F.v1._id, locationId: F.shop._id, type: 'sale', quantity: 3, balanceAfter: 0, ref: { kind: 'sale' } }), (e) => e.code === 121);
  await assert.rejects(M.Variant.create({ productId: F.product._id, sku: 'LK-PR-XL-BLK', size: 'XL', color: { name: 'Black' }, sellingPrice: 10.5, wholesalePrice: 5, costPrice: 1, productName: 'x', styleCode: 'LK-PR' }));
});

test('nightly reconcile finds no drift, then catches a corrupted cache', async () => {
  const run = await reconcile({ now: new Date() });
  assert.equal(run.stats.mismatched, 0, JSON.stringify(run.mismatches));
  await mongoose.connection.db.collection('stock_levels').updateOne({ variantId: F.v1._id, locationId: F.shop._id }, { $inc: { quantity: 7 } });
  await assert.rejects(reconcile({ now: new Date() }), (e) => code(e) === 'JOB_ALREADY_RAN');
  const run2 = await reconcile({ now: new Date(Date.now() + 864e5) });
  assert.equal(run2.stats.mismatched, 1);
  assert.equal(run2.mismatches[0].cached - run2.mismatches[0].computed, 7);
});

test('low-stock alerts are deduplicated per person per day', async () => {
  const { notifyLowStock } = require('../src/services/notifications.service');
  const n1 = await notifyLowStock([{ variant: F.v2, locationId: F.shop._id, quantity: 1 }]);
  const n2 = await notifyLowStock([{ variant: F.v2, locationId: F.shop._id, quantity: 1 }]);
  assert.ok(n1 >= 2); // admin + shop manager
  assert.equal(n2, 0);
});
