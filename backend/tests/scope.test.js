// Shop staff must never see another shop's sales or figures, even by adding ?locationId= to the request (bug 3).
const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const { expect } = require('./expect');
const { setup, teardown, login, setStock, request } = require('./helpers');

let ctx; let admin; let sales; let otherSaleId;
const get = (token, url) => request(ctx.app).get(url).set('Authorization', `Bearer ${token}`);

beforeAll(async () => {
  ctx = await setup();
  admin = await login(ctx.app, 'admin@t.test');
  sales = await login(ctx.app, 'sales@t.test'); // assigned to the Gulberg shop only
  await setStock(ctx.v1, ctx.shop, 5);
  await setStock(ctx.v1, ctx.other, 5);
  const sell = (loc) => request(ctx.app).post('/api/v1/sales').set('Authorization', `Bearer ${admin}`)
    .send({ locationId: String(loc._id), items: [{ variantId: String(ctx.v1._id), quantity: 1 }], payment: { method: 'cash', tendered: 799000 } });
  expect((await sell(ctx.shop)).status).toBe(201);
  const other = await sell(ctx.other);
  expect(other.status).toBe(201);
  otherSaleId = String(other.body.data._id);
});
afterAll(teardown);

describe('Location scope on sales and dashboard', () => {
  test('sales list: own shop is visible, another shop is refused', async () => {
    const own = await get(sales, `/api/v1/sales?locationId=${ctx.shop._id}`);
    expect(own.status).toBe(200);
    expect(own.body.data.length).toBe(1);
    const all = await get(sales, '/api/v1/sales');
    expect(all.body.data.some((s) => String(s._id) === otherSaleId)).toBe(false);
    const leak = await get(sales, `/api/v1/sales?locationId=${ctx.other._id}`);
    expect(leak.status).toBe(403);
  });

  test('dashboard summary and sales series refuse another shop', async () => {
    expect((await get(sales, `/api/v1/dashboard/summary?locationId=${ctx.other._id}`)).status).toBe(403);
    expect((await get(sales, `/api/v1/dashboard/sales-series?locationId=${ctx.other._id}`)).status).toBe(403);
    const own = await get(sales, '/api/v1/dashboard/summary');
    expect(own.status).toBe(200);
  });

  test('an admin can still filter by any shop', async () => {
    const res = await get(admin, `/api/v1/sales?locationId=${ctx.other._id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.map((s) => String(s._id))).toEqual([otherSaleId]);
    expect((await get(admin, `/api/v1/dashboard/summary?locationId=${ctx.other._id}`)).status).toBe(200);
  });
});
