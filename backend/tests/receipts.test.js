const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const { expect, jest } = require('./expect');
const mongoose = require('mongoose');
const { setup, teardown, login, setStock, request } = require('./helpers');
const Receipt = require('../src/modules/receipts/receipt.model');
const Sale = require('../src/modules/sales/sale.model');

let ctx; let admin;
beforeAll(async () => { ctx = await setup(); admin = await login(ctx.app, 'admin@t.test'); await setStock(ctx.v1, ctx.wh, 500); await setStock(ctx.v1, ctx.shop, 50); });
afterAll(teardown);

const newOrder = (qty = 1, payment) => request(ctx.app).post('/api/v1/sales/retailer-orders').set('Authorization', `Bearer ${admin}`)
  .send({ retailerId: String(ctx.retailer._id), items: [{ variantId: String(ctx.v1._id), quantity: qty }], ...(payment ? { payment } : {}) });

describe('Required receipt tests', () => {
  test('1. a tampered receipt fails verification', async () => {
    const sale = await request(ctx.app).post('/api/v1/sales').set('Authorization', `Bearer ${admin}`)
      .send({ locationId: String(ctx.shop._id), items: [{ variantId: String(ctx.v1._id), quantity: 1 }], payment: { method: 'cash', tendered: 800000 } });
    const number = sale.body.data.receipts[0].number;
    const ok = await request(ctx.app).get(`/api/v1/receipts/verify/${number}`);
    expect(ok.body.data.valid).toBe(true);
    // The StockSense seal on the public check page and on the receipt itself reads VERIFIED with the same fingerprint.
    expect(ok.body.data.seal.status).toBe('verified');
    expect(ok.body.data.seal.number).toBe(number);
    expect(ok.body.data.seal.fingerprint).toBe(ok.body.data.code);
    const shown = await request(ctx.app).get(`/api/v1/receipts/${number}`).set('Authorization', `Bearer ${admin}`);
    expect(shown.body.data.seal).toEqual(ok.body.data.seal);
    // Tamper directly in the database (the app itself has no update path for receipts).
    await mongoose.connection.collection('receipts').updateOne({ number }, { $set: { amount: 100 } });
    const bad = await request(ctx.app).get(`/api/v1/receipts/verify/${number}`);
    expect(bad.body.data.valid).toBe(false);
    expect(bad.body.data.seal).toEqual({ status: 'void', number, fingerprint: null, issuedAt: null });
    const shownBad = await request(ctx.app).get(`/api/v1/receipts/${number}`).set('Authorization', `Bearer ${admin}`);
    expect(shownBad.body.data.seal.status).toBe('void');
  });

  test('an unknown receipt number gets a VOID seal', async () => {
    const res = await request(ctx.app).get('/api/v1/receipts/verify/r-99999999');
    expect(res.body.data.valid).toBe(false);
    expect(res.body.data.seal).toEqual({ status: 'void', number: 'R-99999999', fingerprint: null, issuedAt: null });
  });

  test('the app refuses to update a receipt', async () => {
    await expect(Receipt.updateOne({}, { $set: { amount: 1 } })).rejects.toThrow(/append-only/);
  });

  test('2. a duplicate payment confirmation creates no second receipt', async () => {
    const order = await newOrder(2, { method: 'cod', amount: 1200000 });
    const pid = order.body.data.payments[0]._id;
    await Promise.all(Array.from({ length: 5 }, () => request(ctx.app).post(`/api/v1/payments/${pid}/confirm`).set('Authorization', `Bearer ${admin}`).send({ outcome: 'completed' })));
    expect(await Receipt.countDocuments({ paymentId: pid })).toBe(1);
  });

  test('3. receipt numbers stay unique under concurrent payments', async () => {
    const order = await newOrder(10);
    const id = order.body.data._id;
    const results = await Promise.all(Array.from({ length: 10 }, () => request(ctx.app).post(`/api/v1/sales/${id}/payments`).set('Authorization', `Bearer ${admin}`).send({ method: 'cash', amount: 600000 })));
    expect(results.every((r) => r.status === 201)).toBe(true);
    const numbers = results.map((r) => r.body.data.receipt.number);
    expect(new Set(numbers).size).toBe(10);
    expect((await Sale.findById(id)).balanceDue).toBe(0);
  });

  test('4. a refund creates a credit note and leaves the original unchanged', async () => {
    const order = await newOrder(1, { method: 'cash', amount: 600000 });
    const payment = order.body.data.payments[0];
    const original = await Receipt.findOne({ paymentId: payment._id, type: 'receipt' }).lean();
    const res = await request(ctx.app).post(`/api/v1/payments/${payment._id}/refund`).set('Authorization', `Bearer ${admin}`).send({ reason: 'Customer returned the item' });
    expect(res.status).toBe(200);
    const cn = res.body.data.creditNote;
    expect(cn.type).toBe('credit_note');
    expect(cn.number).toMatch(/^CN-/);
    expect(String(cn.originalReceiptId)).toBe(String(original._id));
    const after = await Receipt.findById(original._id).lean();
    expect(after).toEqual(original);
    expect((await request(ctx.app).get(`/api/v1/receipts/verify/${original.number}`)).body.data.valid).toBe(true);
    expect((await request(ctx.app).get(`/api/v1/receipts/verify/${cn.number}`)).body.data.valid).toBe(true);
  });
});
