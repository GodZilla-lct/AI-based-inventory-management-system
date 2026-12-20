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

describe('Location scope on stock levels', () => {
  const ids = (obj) => Object.keys(obj).sort();

  test('shop staff see only their own shop\'s stock', async () => {
    expect((await get(sales, `/api/v1/stock?locationId=${ctx.other._id}`)).status).toBe(403);
    const list = await get(sales, '/api/v1/stock');
    expect(list.status).toBe(200);
    const row = list.body.data.find((r) => String(r.variantId) === String(ctx.v1._id));
    expect(ids(row.quantities)).toEqual([String(ctx.shop._id)]);
    expect(row.total).toBe(row.quantities[String(ctx.shop._id)]);
    expect(list.body.meta.locations.map((l) => String(l._id))).toEqual([String(ctx.shop._id)]);

    const variant = await get(sales, `/api/v1/stock/variant/${ctx.v1._id}`);
    expect(variant.body.data.map((l) => String(l.locationId))).toEqual([String(ctx.shop._id)]);

    const product = await get(sales, `/api/v1/products/${ctx.product._id}`);
    expect(product.body.data.locations.map((l) => String(l._id))).toEqual([String(ctx.shop._id)]);
    expect(ids(product.body.data.variants[0].stock)).toEqual([String(ctx.shop._id)]);

    expect((await get(sales, `/api/v1/variants/search?locationId=${ctx.other._id}`)).status).toBe(403);
  });

  test('an admin still sees every location', async () => {
    const list = await get(admin, `/api/v1/stock?locationId=${ctx.other._id}`);
    expect(list.status).toBe(200);
    const row = list.body.data.find((r) => String(r.variantId) === String(ctx.v1._id));
    expect(row.quantities[String(ctx.other._id)]).toBe(4); // 5 stocked, 1 sold in setup
    expect(ids(row.quantities).length).toBe(3);
    const variant = await get(admin, `/api/v1/stock/variant/${ctx.v1._id}`);
    expect(variant.body.data.length).toBe(3);
  });
});
