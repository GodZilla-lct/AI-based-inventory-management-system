const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const { expect, jest } = require('./expect');
const { setup, teardown, login, setStock, request } = require('./helpers');
const Sale = require('../src/modules/sales/sale.model');
const Payment = require('../src/modules/payments/payment.model');
const Receipt = require('../src/modules/receipts/receipt.model');
const StockLevel = require('../src/modules/inventory/stockLevel.model');
const StockMovement = require('../src/modules/inventory/stockMovement.model');
const receiptService = require('../src/modules/receipts/receipt.service');

let ctx; let admin; let sales;
beforeAll(async () => { ctx = await setup(); admin = await login(ctx.app, 'admin@t.test'); sales = await login(ctx.app, 'sales@t.test'); });
afterAll(teardown);

const shopSale = (token, variant, qty = 1, extra = {}) => request(ctx.app).post('/api/v1/sales').set('Authorization', `Bearer ${token}`)
  .send({ locationId: String(ctx.shop._id), items: [{ variantId: String(variant._id), quantity: qty }], payment: { method: 'cash', tendered: 799000 * qty }, ...extra });

describe('Required payment (ACID) tests', () => {
  test('1. a forced failure mid-transaction leaves no sale, payment or stock change', async () => {
    await setStock(ctx.v1, ctx.shop, 5);
    const before = { sales: await Sale.countDocuments(), pays: await Payment.countDocuments(), moves: await StockMovement.countDocuments() };
    const spy = jest.spyOn(receiptService, 'issue').mockRejectedValueOnce(new Error('simulated crash while writing the receipt'));
    const res = await shopSale(sales, ctx.v1, 2);
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(await Sale.countDocuments()).toBe(before.sales);
    expect(await Payment.countDocuments()).toBe(before.pays);
    expect(await StockMovement.countDocuments()).toBe(before.moves);
    expect((await StockLevel.findOne({ variantId: ctx.v1._id, locationId: ctx.shop._id })).quantity).toBe(5);
  });

  test('2. two simultaneous sales of the last unit: one succeeds, one fails', async () => {
    await setStock(ctx.v2, ctx.shop, 1);
    const [a, b] = await Promise.all([shopSale(sales, ctx.v2), shopSale(admin, ctx.v2)]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 409]);
    const failed = a.status === 409 ? a : b;
    expect(failed.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect((await StockLevel.findOne({ variantId: ctx.v2._id, locationId: ctx.shop._id })).quantity).toBe(0);
  });

  test('3. a duplicate payment confirmation is ignored', async () => {
    await setStock(ctx.v1, ctx.wh, 50);
    const order = await request(ctx.app).post('/api/v1/sales/retailer-orders').set('Authorization', `Bearer ${admin}`)
      .send({ retailerId: String(ctx.retailer._id), items: [{ variantId: String(ctx.v1._id), quantity: 10 }], payment: { method: 'cod', amount: 6000000 } });
    expect(order.status).toBe(201);
    const pending = order.body.data.payments.find((p) => p.status === 'pending');
    const confirm = () => request(ctx.app).post(`/api/v1/payments/${pending._id}/confirm`).set('Authorization', `Bearer ${admin}`).send({ outcome: 'completed' });
    const [c1, c2] = await Promise.all([confirm(), confirm()]);
    const c3 = await confirm();
    expect([c1.status, c2.status, c3.status].every((s) => s === 200)).toBe(true);
    expect(await Receipt.countDocuments({ paymentId: pending._id, type: 'receipt' })).toBe(1);
    const sale = await Sale.findById(order.body.data._id);
    expect(sale.amountPaid).toBe(6000000);
    expect(sale.balanceDue).toBe(0);
    expect(sale.paymentStatus).toBe('paid');
  });

  test('4. an invalid status transition is rejected', async () => {
    const order = await request(ctx.app).post('/api/v1/sales/retailer-orders').set('Authorization', `Bearer ${admin}`)
      .send({ retailerId: String(ctx.retailer._id), items: [{ variantId: String(ctx.v1._id), quantity: 2 }], payment: { method: 'bank_transfer', amount: 100000 } });
    const pending = order.body.data.payments[0];
    const refundPending = await request(ctx.app).post(`/api/v1/payments/${pending._id}/refund`).set('Authorization', `Bearer ${admin}`).send({ reason: 'test' });
    expect(refundPending.status).toBe(409);
    expect(refundPending.body.error.code).toBe('INVALID_TRANSITION');
    await request(ctx.app).post(`/api/v1/payments/${pending._id}/confirm`).set('Authorization', `Bearer ${admin}`).send({ outcome: 'failed' });
    const confirmFailed = await request(ctx.app).post(`/api/v1/payments/${pending._id}/confirm`).set('Authorization', `Bearer ${admin}`).send({ outcome: 'completed' });
    expect(confirmFailed.status).toBe(409);
    expect((await Payment.findById(pending._id)).status).toBe('failed');
  });
});

describe('Partial payments and credit', () => {
  test('payments can never exceed the balance due', async () => {
    await setStock(ctx.v1, ctx.wh, 50);
    const order = await request(ctx.app).post('/api/v1/sales/retailer-orders').set('Authorization', `Bearer ${admin}`)
      .send({ retailerId: String(ctx.retailer._id), items: [{ variantId: String(ctx.v1._id), quantity: 1 }] });
    const id = order.body.data._id;
    const pay = (amount) => request(ctx.app).post(`/api/v1/sales/${id}/payments`).set('Authorization', `Bearer ${admin}`).send({ method: 'cash', amount });
    expect((await pay(400000)).status).toBe(201);
    const over = await pay(300000);
    expect(over.status).toBe(400);
    expect(over.body.error.code).toBe('OVERPAYMENT');
    const [x, y] = await Promise.all([pay(200000), pay(200000)]);
    expect([x.status, y.status].sort()).toEqual([201, 400]);
    const sale = await Sale.findById(id);
    expect(sale.balanceDue).toBe(0);
    expect(sale.paymentStatus).toBe('paid');
  });

  test('a declined wallet payment saves nothing', async () => {
    await setStock(ctx.v1, ctx.shop, 3);
    const n = await Sale.countDocuments();
    const res = await request(ctx.app).post('/api/v1/sales').set('Authorization', `Bearer ${sales}`)
      .send({ locationId: String(ctx.shop._id), items: [{ variantId: String(ctx.v1._id), quantity: 1 }], payment: { method: 'digital', wallet: 'jazzcash', reference: 'FAIL' } });
    expect(res.status).toBe(402);
    expect(await Sale.countDocuments()).toBe(n);
    expect((await StockLevel.findOne({ variantId: ctx.v1._id, locationId: ctx.shop._id })).quantity).toBe(3);
  });

  test('a retried request with the same idempotency key creates one sale', async () => {
    await setStock(ctx.v1, ctx.shop, 3);
    const key = 'retry-test-key-123';
    const [a, b] = await Promise.all([shopSale(sales, ctx.v1, 1, { idempotencyKey: key }), shopSale(sales, ctx.v1, 1, { idempotencyKey: key })]);
    expect(String(a.body.data._id)).toBe(String(b.body.data._id));
    expect(await Sale.countDocuments({ idempotencyKey: key })).toBe(1);
    expect((await StockLevel.findOne({ variantId: ctx.v1._id, locationId: ctx.shop._id })).quantity).toBe(2);
  });
});

describe('Payment idempotency keys (bug 1)', () => {
  const newOrder = async (qty = 1) => {
    await setStock(ctx.v1, ctx.wh, 50);
    const order = await request(ctx.app).post('/api/v1/sales/retailer-orders').set('Authorization', `Bearer ${admin}`)
      .send({ retailerId: String(ctx.retailer._id), items: [{ variantId: String(ctx.v1._id), quantity: qty }] });
    expect(order.status).toBe(201);
    return order.body.data._id;
  };
  const pay = (id, body) => request(ctx.app).post(`/api/v1/sales/${id}/payments`).set('Authorization', `Bearer ${admin}`).send(body);

  test('two equal instalments with fresh keys are both saved', async () => {
    const id = await newOrder(1); // 600000 wholesale
    expect((await pay(id, { method: 'cash', amount: 200000, idempotencyKey: 'instalment-a' })).status).toBe(201);
    expect((await pay(id, { method: 'cash', amount: 200000, idempotencyKey: 'instalment-b' })).status).toBe(201);
    expect(await Payment.countDocuments({ saleId: id, status: 'completed' })).toBe(2);
    expect((await Sale.findById(id)).amountPaid).toBe(400000);
  });

  test('a replayed key returns the same payment; reusing it for a different payment is refused', async () => {
    const id = await newOrder(1);
    const first = await pay(id, { method: 'cash', amount: 100000, idempotencyKey: 'replay-key' });
    expect(first.status).toBe(201);
    const replay = await pay(id, { method: 'cash', amount: 100000, idempotencyKey: 'replay-key' });
    expect(String(replay.body.data.payment._id)).toBe(String(first.body.data.payment._id));
    const otherAmount = await pay(id, { method: 'cash', amount: 150000, idempotencyKey: 'replay-key' });
    expect(otherAmount.status).toBe(409);
    expect(otherAmount.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const otherSale = await newOrder(1);
    const crossSale = await pay(otherSale, { method: 'cash', amount: 100000, idempotencyKey: 'replay-key' });
    expect(crossSale.status).toBe(409);
    expect((await Sale.findById(otherSale)).amountPaid).toBe(0);
    expect(await Payment.countDocuments({ saleId: id })).toBe(1);
  });

  test('retrying a declined wallet payment is not reported as success', async () => {
    const id = await newOrder(1);
    const body = { method: 'digital', wallet: 'jazzcash', amount: 100000, reference: 'FAIL', idempotencyKey: 'declined-key' };
    const r1 = await pay(id, body);
    expect(r1.status).toBe(402);
    const r2 = await pay(id, body);
    expect(r2.status).toBe(402);
    const ok = await pay(id, { ...body, reference: undefined });
    expect(ok.status).toBe(201);
    expect(ok.body.data.payment.status).toBe('completed');
    const sale = await Sale.findById(id);
    expect(sale.amountPaid).toBe(100000);
    expect(await Payment.countDocuments({ saleId: id, status: 'failed' })).toBe(2);
  });
});
