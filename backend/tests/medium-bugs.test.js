// Regression tests for the medium and low bugs found in the December 2026 review (bugs 6–11 and 13).
const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const { expect } = require('./expect');
const { setup, teardown, login, setStock, request } = require('./helpers');
const Sale = require('../src/modules/sales/sale.model');
const Payment = require('../src/modules/payments/payment.model');
const Variant = require('../src/modules/catalog/variant.model');
const Notification = require('../src/modules/notifications/notification.model');
const notifications = require('../src/modules/notifications/notification.service');
const { startOfDayPK, startOfMonthPK, reportRange } = require('../src/utils/time');

let ctx; let admin; let mgr; let sales; let inv; let ret;
beforeAll(async () => {
  ctx = await setup();
  [admin, mgr, sales, inv, ret] = await Promise.all(['admin@t.test', 'mgr@t.test', 'sales@t.test', 'inv@t.test', 'ret@t.test'].map((e) => login(ctx.app, e)));
});
afterAll(teardown);

const auth = (t) => ({ Authorization: `Bearer ${t}` });
const api = (method, url, token) => request(ctx.app)[method](`/api/v1${url}`).set(auth(token));
const shopSale = (n) => api('post', '/sales', sales)
  .send({ locationId: String(ctx.shop._id), items: [{ variantId: String(ctx.v1._id), quantity: n }], payment: { method: 'cash', tendered: 799000 * n } });

describe('Bug 6: read alerts stay read', () => {
  test('the hourly re-scan keeps an alert read; going out of stock makes it unread again', async () => {
    await Notification.deleteMany({});
    await setStock(ctx.v2, ctx.shop, 2); // below minStock 5
    await notifications.checkLowStock([{ variantId: ctx.v2._id, locationId: ctx.shop._id }]);
    const list = await api('get', '/notifications', admin);
    const alert = list.body.data.find((n) => n.type === 'low_stock');
    expect(alert.read).toBe(false);
    expect((await api('patch', `/notifications/${alert._id}/read`, admin)).status).toBe(200);

    await notifications.checkLowStock([{ variantId: ctx.v2._id, locationId: ctx.shop._id }]); // the scheduled scan
    let again = (await api('get', '/notifications', admin)).body.data.find((n) => n._id === alert._id);
    expect(again.read).toBe(true);
    expect(await Notification.countDocuments({ dedupeKey: `stock:${ctx.v2._id}:${ctx.shop._id}` })).toBe(1);

    await setStock(ctx.v2, ctx.shop, 0);
    await notifications.checkLowStock([{ variantId: ctx.v2._id, locationId: ctx.shop._id }]);
    again = (await api('get', '/notifications', admin)).body.data.find((n) => n._id === alert._id);
    expect(again.type).toBe('out_of_stock');
    expect(again.read).toBe(false);
  });
});

describe('Bug 7: product profit is net of returns', () => {
  test('returned pieces come off units, revenue and cost', async () => {
    await Sale.deleteMany({});
    await setStock(ctx.v1, ctx.shop, 10);
    const s = await shopSale(3);
    expect(s.status).toBe(201);
    const r = await api('post', `/sales/${s.body.data._id}/returns`, mgr).send({ lines: [{ lineIndex: 0, quantity: 1, condition: 'restockable' }] });
    expect(r.status).toBe(201);
    const rep = await api('get', '/dashboard/reports/sales', admin);
    expect(rep.status).toBe(200);
    const row = rep.body.data.byProduct.find((p) => p.code === 'DJ-CL');
    expect(row.units).toBe(2);
    expect(row.returnedUnits).toBe(1);
    expect(row.revenue).toBe(799000 * 2);
    expect(row.cost).toBe(500000 * 2);
    expect(row.grossProfit).toBe(299000 * 2);
  });
});

describe('Bug 8: colours that start the same get different SKUs', () => {
  test('"Dark Blue" and "Dark Green" can be created together', async () => {
    const res = await api('post', '/products', inv).send({
      name: 'Chino Pants', code: 'CHN', gender: 'men', sizes: ['M'], colors: ['Dark Blue', 'Dark Green', 'Dark Grey'],
      sellingPrice: 300000, wholesalePrice: 200000, costPrice: 150000,
    });
    expect(res.status).toBe(201);
    const skus = (await Variant.find({ productId: res.body.data._id }).lean()).map((v) => v.sku).sort();
    expect(skus).toEqual(['CHN-M-DGR', 'CHN-M-DGR-2', 'CHN-M-DBL'].sort());
  });
});

describe('Bug 9: minimum stock survives a partial update', () => {
  test('a PATCH without minStock keeps it', async () => {
    const v = await Variant.create({ productId: ctx.product._id, sku: 'DJ-CL-XL-BLK', size: 'XL', color: 'Black', sellingPrice: 1, wholesalePrice: 1, costPrice: 1, minStock: 25 });
    const res = await api('patch', `/variants/${v._id}`, inv).send({ sellingPrice: 899000 });
    expect(res.status).toBe(200);
    const after = await Variant.findById(v._id).lean();
    expect(after.minStock).toBe(25);
    expect(after.sellingPrice).toBe(899000);
  });
});

describe('Bug 10: refunding a payment after a partial return', () => {
  test('gives a clear 409, not a 500, and leaves the sale unchanged', async () => {
    await setStock(ctx.v1, ctx.shop, 10);
    const s = await shopSale(3);
    const saleId = s.body.data._id;
    expect((await api('post', `/sales/${saleId}/returns`, mgr).send({ lines: [{ lineIndex: 0, quantity: 1, condition: 'restockable' }] })).status).toBe(201);
    const pay = await Payment.findOne({ saleId, kind: 'payment' }).lean();
    const before = await Sale.findById(saleId).lean();
    const res = await api('post', `/payments/${pay._id}/refund`, admin).send({ reason: 'test' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('REFUND_EXCEEDS_PAID');
    const after = await Sale.findById(saleId).lean();
    expect(after.amountPaid).toBe(before.amountPaid);
    expect((await Payment.findById(pay._id).lean()).status).toBe('completed');
  });
});

describe('Bug 11: report days are Pakistan days', () => {
  test('start of day and month are midnight in Pakistan', () => {
    // 21 Dec 2026 01:00 in Pakistan is 20 Dec 20:00 UTC.
    const t = new Date('2026-12-20T20:00:00Z');
    expect(startOfDayPK(t).toISOString()).toBe('2026-12-20T19:00:00.000Z');
    expect(startOfMonthPK(new Date('2026-11-30T20:00:00Z')).toISOString()).toBe('2026-11-30T19:00:00.000Z');
  });
  test('a date-only range covers whole Pakistan days, including the last one', () => {
    const { from, to } = reportRange({ from: '2026-12-01', to: '2026-12-01' });
    expect(from.toISOString()).toBe('2026-11-30T19:00:00.000Z');
    expect(to.toISOString()).toBe('2026-12-01T19:00:00.000Z');
  });
  test('a bad date is a 400', async () => {
    const res = await api('get', '/dashboard/reports/sales?from=not-a-date', admin);
    expect(res.status).toBe(400);
  });
});

describe('Bug 13: retailers see refunds as refunds', () => {
  test('account payments carry kind and the credit note number', async () => {
    await setStock(ctx.v1, ctx.wh, 10);
    const order = await api('post', '/sales/retailer-orders', admin).send({ retailerId: String(ctx.retailer._id), locationId: String(ctx.wh._id), items: [{ variantId: String(ctx.v1._id), quantity: 2 }] });
    expect(order.status).toBe(201);
    const saleId = order.body.data._id;
    expect((await api('post', `/sales/${saleId}/payments`, admin).send({ method: 'cash', amount: 1200000, idempotencyKey: 'bug13-pay-0001' })).status).toBe(201);
    const r = await api('post', `/sales/${saleId}/returns`, admin).send({ lines: [{ lineIndex: 0, quantity: 2, condition: 'restockable' }], refundMode: 'refund' });
    expect(r.status).toBe(201);
    const acc = await api('get', '/account', ret);
    expect(acc.status).toBe(200);
    const refund = acc.body.data.payments.find((p) => p.kind === 'refund');
    expect(refund).toBeTruthy();
    expect(refund.creditNoteNumber).toMatch(/^CN-/);
    expect(refund.receiptNumber).toBeUndefined();
  });
});
