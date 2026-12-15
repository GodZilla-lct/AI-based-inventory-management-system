const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const mongoose = require('mongoose');
const { expect } = require('./expect');
const { setup, teardown, login, setStock, request } = require('./helpers');
const Sale = require('../src/modules/sales/sale.model');
const SaleReturn = require('../src/modules/sales/saleReturn.model');
const Payment = require('../src/modules/payments/payment.model');
const Receipt = require('../src/modules/receipts/receipt.model');
const Retailer = require('../src/modules/parties/retailer.model');
const StockLevel = require('../src/modules/inventory/stockLevel.model');
const StockMovement = require('../src/modules/inventory/stockMovement.model');
const { findViolations } = require('../src/db/setup');

let ctx; let admin; let mgr; let sales; let inv;
beforeAll(async () => {
  ctx = await setup();
  [admin, mgr, sales, inv] = await Promise.all(['admin@t.test', 'mgr@t.test', 'sales@t.test', 'inv@t.test'].map((e) => login(ctx.app, e)));
});
afterAll(teardown);

const auth = (t) => ({ Authorization: `Bearer ${t}` });
const qty = async (v, loc) => (await StockLevel.findOne({ variantId: v._id, locationId: loc._id }))?.quantity ?? 0;
const shopSale = (n) => request(ctx.app).post('/api/v1/sales').set(auth(sales))
  .send({ locationId: String(ctx.shop._id), items: [{ variantId: String(ctx.v1._id), quantity: n }], payment: { method: 'cash', tendered: 799000 * n } });
const doReturn = (token, saleId, body) => request(ctx.app).post(`/api/v1/sales/${saleId}/returns`).set(auth(token)).send(body);

describe('Sale returns', () => {
  test('partial return of a paid shop sale: restocks, refunds, issues a credit note, keeps the receipt', async () => {
    await setStock(ctx.v1, ctx.shop, 10);
    const s = await shopSale(3);
    expect(s.status).toBe(201);
    const saleId = s.body.data._id;
    const receiptBefore = await Receipt.findOne({ saleId, type: 'receipt' }).lean();

    const r = await doReturn(mgr, saleId, { lines: [{ lineIndex: 0, quantity: 1, condition: 'restockable', reason: 'Wrong size' }], idempotencyKey: 'ret-test-0001' });
    expect(r.status).toBe(201);
    expect(r.body.data.saleReturn.number).toMatch(/^RET-\d{5}$/);
    expect(r.body.data.saleReturn.refundAmount).toBe(799000);
    expect(r.body.data.creditNote.number).toMatch(/^CN-/);
    expect(await qty(ctx.v1, ctx.shop)).toBe(8); // 10 - 3 + 1

    const sale = await Sale.findById(saleId).lean();
    expect(sale.lineItems[0].returnableQty).toBe(2);
    expect(sale.returnedAmount).toBe(799000);
    expect(sale.amountPaid).toBe(799000 * 2);
    expect(sale.amountRefunded).toBe(799000);
    expect(sale.balanceDue).toBe(0);
    expect(sale.paymentStatus).toBe('partially_refunded');
    expect(await Payment.countDocuments({ saleId, kind: 'refund', amount: 799000 })).toBe(1);
    const after = await Receipt.findOne({ _id: receiptBefore._id }).lean();
    expect(after.signature).toBe(receiptBefore.signature);

    // same idempotency key again: nothing new happens
    const again = await doReturn(mgr, saleId, { lines: [{ lineIndex: 0, quantity: 1, condition: 'restockable' }], idempotencyKey: 'ret-test-0001' });
    expect(again.status).toBe(200);
    expect(await SaleReturn.countDocuments({ saleId })).toBe(1);
  });

  test('cannot return more than was sold, even with two returns at the same moment', async () => {
    await setStock(ctx.v1, ctx.shop, 10);
    const s = await shopSale(2);
    const saleId = s.body.data._id;
    const over = await doReturn(mgr, saleId, { lines: [{ lineIndex: 0, quantity: 3, condition: 'restockable' }] });
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('RETURN_EXCEEDS_SOLD');
    const [a, b] = await Promise.all([
      doReturn(mgr, saleId, { lines: [{ lineIndex: 0, quantity: 2, condition: 'restockable' }] }),
      doReturn(admin, saleId, { lines: [{ lineIndex: 0, quantity: 2, condition: 'restockable' }] }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const sale = await Sale.findById(saleId).lean();
    expect(sale.lineItems[0].returnedQty).toBe(2);
    expect(sale.returnedAmount).toBe(sale.total);
    expect(await qty(ctx.v1, ctx.shop)).toBe(10);
  });

  test('damaged items are not restocked', async () => {
    await setStock(ctx.v1, ctx.shop, 5);
    const s = await shopSale(1);
    const r = await doReturn(mgr, s.body.data._id, { lines: [{ lineIndex: 0, quantity: 1, condition: 'damaged', reason: 'Torn seam' }] });
    expect(r.status).toBe(201);
    expect(await qty(ctx.v1, ctx.shop)).toBe(4);
    expect(await StockMovement.countDocuments({ type: 'sale_return', 'reference.id': new mongoose.Types.ObjectId(s.body.data._id) })).toBe(0);
  });

  test('retailer return on an unpaid order reduces what they owe instead of refunding', async () => {
    await setStock(ctx.v2, ctx.wh, 40);
    const o = await request(ctx.app).post('/api/v1/sales/retailer-orders').set(auth(admin))
      .send({ retailerId: String(ctx.retailer._id), items: [{ variantId: String(ctx.v2._id), quantity: 10 }] });
    expect(o.status).toBe(201);
    const balBefore = (await Retailer.findById(ctx.retailer._id)).balance;
    const r = await doReturn(admin, o.body.data._id, { lines: [{ lineIndex: 0, quantity: 4, condition: 'restockable' }] });
    expect(r.status).toBe(201);
    expect(r.body.data.saleReturn.refundMode).toBe('reduce_balance');
    expect(r.body.data.saleReturn.balanceReduced).toBe(600000 * 4);
    expect(r.body.data.creditNote).toBe(null);
    expect((await Retailer.findById(ctx.retailer._id)).balance).toBe(balBefore - 600000 * 4);
    const sale = await Sale.findById(o.body.data._id).lean();
    expect(sale.balanceDue).toBe(600000 * 6);
    expect(await qty(ctx.v2, ctx.wh)).toBe(34);
    // a sale with returns cannot be cancelled any more
    const c = await request(ctx.app).post(`/api/v1/sales/${o.body.data._id}/cancel`).set(auth(admin)).send({ reason: 'test cancel' });
    expect(c.body.error.code).toBe('HAS_RETURNS');
  });

  test('a salesperson cannot process returns; a shop manager cannot touch another shop', async () => {
    await setStock(ctx.v1, ctx.other, 5);
    const s = await shopSale(1);
    const r = await doReturn(sales, s.body.data._id, { lines: [{ lineIndex: 0, quantity: 1, condition: 'restockable' }] });
    expect(r.status).toBe(403);
    const o = await request(ctx.app).post('/api/v1/sales').set(auth(admin))
      .send({ locationId: String(ctx.other._id), items: [{ variantId: String(ctx.v1._id), quantity: 1 }], payment: { method: 'cash', tendered: 799000 } });
    const r2 = await doReturn(mgr, o.body.data._id, { lines: [{ lineIndex: 0, quantity: 1, condition: 'restockable' }] });
    expect(r2.status).toBe(403);
  });
});

describe('Database-level rules (validators)', () => {
  test('MongoDB itself rejects negative stock, a wrong-sign movement and money that does not add up', async () => {
    const db = mongoose.connection.db;
    const level = await StockLevel.findOne({ variantId: ctx.v1._id, locationId: ctx.shop._id }).lean();
    const err = async (fn) => { try { await fn(); return null; } catch (e) { return e.code; } };
    expect(await err(() => db.collection('stock_levels').updateOne({ _id: level._id }, { $set: { quantity: -1 } }))).toBe(121);
    expect(await err(() => db.collection('stock_movements').insertOne({ variantId: ctx.v1._id, productId: ctx.product._id, locationId: ctx.shop._id, type: 'sale', quantity: 3, balanceAfter: 1 }))).toBe(121);
    const sale = await Sale.findOne({ status: 'completed' }).lean();
    expect(await err(() => db.collection('sales').updateOne({ _id: sale._id }, { $inc: { amountPaid: 100 } }))).toBe(121);
    expect(await err(() => db.collection('sales').updateOne({ _id: sale._id }, { $inc: { 'lineItems.0.returnableQty': 1 } }))).toBe(121);
    expect(await err(() => db.collection('receipts').updateOne({}, { $set: { signature: 'forged' } }))).toBe(121);
  });

  test('all data written by the tests passes every rule', async () => {
    expect(await findViolations()).toEqual({});
  });
});

describe('Suppliers', () => {
  test('inventory manager adds a supplier and receives stock from it', async () => {
    const c = await request(ctx.app).post('/api/v1/suppliers').set(auth(inv)).send({ name: 'Sialkot Denim Mills', city: 'Sialkot', supplies: ['Denim'] });
    expect(c.status).toBe(201);
    expect(c.body.data.code).toMatch(/^SUP-\d{3}$/);
    const rcv = await request(ctx.app).post('/api/v1/stock/receive').set(auth(inv))
      .send({ locationId: String(ctx.wh._id), supplierId: c.body.data._id, reference: 'GRN-1', items: [{ variantId: String(ctx.v1._id), quantity: 20 }] });
    expect(rcv.status).toBe(201);
    const list = await request(ctx.app).get('/api/v1/suppliers').set(auth(inv));
    expect(list.body.data.find((s) => s._id === c.body.data._id).received90d).toBe(20);
    const denied = await request(ctx.app).get('/api/v1/suppliers').set(auth(sales));
    expect(denied.status).toBe(403);
  });
});
