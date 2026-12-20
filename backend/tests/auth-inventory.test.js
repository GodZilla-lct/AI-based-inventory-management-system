const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const { expect, jest } = require('./expect');
const { setup, teardown, login, setStock, request } = require('./helpers');
const StockLevel = require('../src/modules/inventory/stockLevel.model');
const StockMovement = require('../src/modules/inventory/stockMovement.model');
const Notification = require('../src/modules/notifications/notification.model');
const AuditLog = require('../src/modules/audit/auditLog.model');

let ctx;
beforeAll(async () => { ctx = await setup(); });
afterAll(teardown);

describe('Authentication and permissions', () => {
  test('wrong password counts down, then locks the account', async () => {
    let res;
    for (let i = 0; i < 4; i += 1) res = await request(ctx.app).post('/api/v1/auth/login').send({ email: 'lock@t.test', password: 'nope-nope' });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toMatch(/1 try left/);
    res = await request(ctx.app).post('/api/v1/auth/login').send({ email: 'lock@t.test', password: 'nope-nope' });
    expect(res.status).toBe(423);
    res = await request(ctx.app).post('/api/v1/auth/login').send({ email: 'lock@t.test', password: 'Password@123' });
    expect(res.status).toBe(423);
  });

  test('refresh token rotates and the old one stops working', async () => {
    const r = await request(ctx.app).post('/api/v1/auth/login').send({ email: 'inv@t.test', password: 'Password@123', client: 'mobile' });
    const old = r.body.data.refreshToken;
    const r2 = await request(ctx.app).post('/api/v1/auth/refresh').send({ refreshToken: old });
    expect(r2.status).toBe(200);
    expect(r2.body.data.refreshToken).not.toBe(old);
    expect((await request(ctx.app).post('/api/v1/auth/refresh').send({ refreshToken: old })).status).toBe(401);
  });

  test('salesperson cannot adjust stock, see the audit log, or sell at another shop', async () => {
    const t = await login(ctx.app, 'sales@t.test');
    expect((await request(ctx.app).get('/api/v1/audit').set('Authorization', `Bearer ${t}`)).status).toBe(403);
    expect((await request(ctx.app).post('/api/v1/stock/adjustments').set('Authorization', `Bearer ${t}`)
      .send({ variantId: String(ctx.v1._id), locationId: String(ctx.shop._id), direction: 'add', quantity: 1, reason: 'Damaged' })).status).toBe(403);
    await setStock(ctx.v1, ctx.other, 5);
    const res = await request(ctx.app).post('/api/v1/sales').set('Authorization', `Bearer ${t}`)
      .send({ locationId: String(ctx.other._id), items: [{ variantId: String(ctx.v1._id), quantity: 1 }], payment: { method: 'cash' } });
    expect(res.status).toBe(403);
  });

  test('cost price is hidden from salespeople', async () => {
    const t = await login(ctx.app, 'sales@t.test');
    const res = await request(ctx.app).get(`/api/v1/products/${ctx.product._id}`).set('Authorization', `Bearer ${t}`);
    expect(res.body.data.variants[0].costPrice).toBeUndefined();
    const a = await login(ctx.app, 'admin@t.test');
    const res2 = await request(ctx.app).get(`/api/v1/products/${ctx.product._id}`).set('Authorization', `Bearer ${a}`);
    expect(res2.body.data.variants[0].costPrice).toBe(500000);
  });

  test('a retailer only sees its own account', async () => {
    const t = await login(ctx.app, 'ret@t.test');
    expect((await request(ctx.app).get('/api/v1/sales').set('Authorization', `Bearer ${t}`)).status).toBe(403);
    const acc = await request(ctx.app).get('/api/v1/account').set('Authorization', `Bearer ${t}`);
    expect(acc.body.data.retailer.name).toBe('Al-Noor Garments');
  });
});

describe('Stock ledger and alerts', () => {
  test('adjustment writes a ledger row, updates the balance and an audit entry', async () => {
    await setStock(ctx.v2, ctx.wh, 20);
    const t = await login(ctx.app, 'inv@t.test');
    const res = await request(ctx.app).post('/api/v1/stock/adjustments').set('Authorization', `Bearer ${t}`)
      .send({ variantId: String(ctx.v2._id), locationId: String(ctx.wh._id), direction: 'remove', quantity: 3, reason: 'Damaged' });
    expect(res.status).toBe(201);
    expect(res.body.data.balanceAfter).toBe(17);
    const rows = await StockMovement.find({ variantId: ctx.v2._id, locationId: ctx.wh._id });
    expect(rows.reduce((s, r) => s + r.quantity, 0)).toBe(17);
    expect(await AuditLog.countDocuments({ action: 'stock.adjust' })).toBeGreaterThan(0);
  });

  test('stock cannot go negative', async () => {
    const t = await login(ctx.app, 'inv@t.test');
    const res = await request(ctx.app).post('/api/v1/stock/adjustments').set('Authorization', `Bearer ${t}`)
      .send({ variantId: String(ctx.v2._id), locationId: String(ctx.wh._id), direction: 'remove', quantity: 999, reason: 'Damaged' });
    expect(res.status).toBe(409);
    expect((await StockLevel.findOne({ variantId: ctx.v2._id, locationId: ctx.wh._id })).quantity).toBe(17);
  });

  test('selling below minimum stock raises a low-stock alert', async () => {
    await setStock(ctx.v2, ctx.shop, 6);
    const t = await login(ctx.app, 'sales@t.test');
    await request(ctx.app).post('/api/v1/sales').set('Authorization', `Bearer ${t}`)
      .send({ locationId: String(ctx.shop._id), items: [{ variantId: String(ctx.v2._id), quantity: 2 }], payment: { method: 'cash', tendered: 1600000 } });
    await new Promise((r) => setTimeout(r, 300));
    const n = await Notification.findOne({ dedupeKey: `stock:${ctx.v2._id}:${ctx.shop._id}`, resolvedAt: null });
    expect(n).toBeTruthy();
    expect(n.type).toBe('low_stock');
    const mgr = await login(ctx.app, 'inv@t.test');
    const list = await request(ctx.app).get('/api/v1/notifications').set('Authorization', `Bearer ${mgr}`);
    expect(list.body.data.some((x) => x.dedupeKey === n.dedupeKey)).toBe(true);
  });

  test('transfer request then approval moves stock between locations', async () => {
    await setStock(ctx.v1, ctx.wh, 40);
    await setStock(ctx.v1, ctx.shop, 0);
    const mgr = await login(ctx.app, 'mgr@t.test');
    const req = await request(ctx.app).post('/api/v1/stock/transfers').set('Authorization', `Bearer ${mgr}`)
      .send({ variantId: String(ctx.v1._id), fromLocationId: String(ctx.wh._id), toLocationId: String(ctx.shop._id), quantity: 12 });
    expect(req.status).toBe(201);
    expect(req.body.data.status).toBe('requested');
    const inv = await login(ctx.app, 'inv@t.test');
    const ap = await request(ctx.app).post(`/api/v1/stock/transfers/${req.body.data._id}/approve`).set('Authorization', `Bearer ${inv}`);
    expect(ap.status).toBe(200);
    expect((await StockLevel.findOne({ variantId: ctx.v1._id, locationId: ctx.wh._id })).quantity).toBe(28);
    expect((await StockLevel.findOne({ variantId: ctx.v1._id, locationId: ctx.shop._id })).quantity).toBe(12);
    const again = await request(ctx.app).post(`/api/v1/stock/transfers/${req.body.data._id}/approve`).set('Authorization', `Bearer ${inv}`);
    expect(again.status).toBe(409);
  });
});

describe('Password reset ends existing sessions (bug 5)', () => {
  test('old access and refresh tokens stop working; the new password works', async () => {
    const admin = await login(ctx.app, 'admin@t.test');
    const created = await request(ctx.app).post('/api/v1/users').set('Authorization', `Bearer ${admin}`)
      .send({ name: 'Reset Me', email: 'reset@t.test', password: 'Password@123', roleKey: 'salesperson', locationIds: [String(ctx.shop._id)] });
    expect(created.status).toBe(201);
    const first = await request(ctx.app).post('/api/v1/auth/login').send({ email: 'reset@t.test', password: 'Password@123', client: 'mobile' });
    const { accessToken, refreshToken } = first.body.data;
    const asOld = () => request(ctx.app).get('/api/v1/sales').set('Authorization', `Bearer ${accessToken}`);
    expect((await asOld()).status).toBe(200);

    await new Promise((r) => setTimeout(r, 1100)); // JWT iat has 1-second resolution
    const reset = await request(ctx.app).patch(`/api/v1/users/${created.body.data._id}`).set('Authorization', `Bearer ${admin}`).send({ password: 'NewPassword@456' });
    expect(reset.status).toBe(200);

    expect((await asOld()).status).toBe(401);
    expect((await request(ctx.app).post('/api/v1/auth/refresh').send({ refreshToken })).status).toBe(401);
    expect((await request(ctx.app).post('/api/v1/auth/login').send({ email: 'reset@t.test', password: 'Password@123', client: 'mobile' })).status).toBe(401);
    const fresh = await request(ctx.app).post('/api/v1/auth/login').send({ email: 'reset@t.test', password: 'NewPassword@456', client: 'mobile' });
    expect(fresh.status).toBe(200);
    expect((await request(ctx.app).get('/api/v1/sales').set('Authorization', `Bearer ${fresh.body.data.accessToken}`)).status).toBe(200);
  });

  test('editing a user without changing the password keeps their sessions', async () => {
    const admin = await login(ctx.app, 'admin@t.test');
    const first = await request(ctx.app).post('/api/v1/auth/login').send({ email: 'reset@t.test', password: 'NewPassword@456', client: 'mobile' });
    const users = await request(ctx.app).get('/api/v1/users').set('Authorization', `Bearer ${admin}`);
    const id = users.body.data.find((u) => u.email === 'reset@t.test')._id;
    expect((await request(ctx.app).patch(`/api/v1/users/${id}`).set('Authorization', `Bearer ${admin}`).send({ phone: '03001234567' })).status).toBe(200);
    expect((await request(ctx.app).post('/api/v1/auth/refresh').send({ refreshToken: first.body.data.refreshToken })).status).toBe(200);
  });
});
