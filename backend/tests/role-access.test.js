// Every role gets the same dashboard layout, but only the data its role (RBAC), permissions (PBAC) and
// locations or retailer (ABAC) allow. These tests pin that down so a UI change can't widen access by accident.
const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const { expect } = require('./expect');
const { setup, teardown, login, setStock, request } = require('./helpers');
const Sale = require('../src/modules/sales/sale.model');
const Notification = require('../src/modules/notifications/notification.model');
const Product = require('../src/modules/catalog/product.model');
const Variant = require('../src/modules/catalog/variant.model');

let ctx; const tok = {};
const get = (who, url) => request(ctx.app).get(url).set('Authorization', `Bearer ${tok[who]}`);
const ids = (list) => list.map((x) => String(x._id)).sort();
const DAY = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  ctx = await setup();
  for (const [who, email] of Object.entries({ admin: 'admin@t.test', inventory: 'inv@t.test', manager: 'mgr@t.test', sales: 'sales@t.test', retailer: 'ret@t.test', dispatch: 'dispatch@t.test' })) {
    tok[who] = await login(ctx.app, email);
  }
  await setStock(ctx.v1, ctx.shop, 25);
  await setStock(ctx.v1, ctx.other, 25);
  await setStock(ctx.v1, ctx.wh, 7);
  // 20 pieces sold at each shop, moved back 45 days so they count as the "previous 30 days" for trends.
  const sell = (loc) => request(ctx.app).post('/api/v1/sales').set('Authorization', `Bearer ${tok.admin}`)
    .send({ locationId: String(loc._id), items: [{ variantId: String(ctx.v1._id), quantity: 20 }], payment: { method: 'cash', tendered: 20 * 799000 } });
  expect((await sell(ctx.shop)).status).toBe(201);
  expect((await sell(ctx.other)).status).toBe(201);
  await Sale.collection.updateMany({}, { $set: { createdAt: new Date(Date.now() - 45 * DAY) } });
  // One open alert at each shop, addressed to shop managers.
  await Notification.insertMany([
    { roleKeys: ['shop_manager'], locationId: ctx.shop._id, type: 'low_stock', severity: 'warning', title: 'Own shop alert', message: 'x' },
    { roleKeys: ['shop_manager'], locationId: ctx.other._id, type: 'low_stock', severity: 'warning', title: 'Other shop alert', message: 'x' },
  ]);
  // A product that hasn't launched yet: only catalogue and stock roles may see it.
  ctx.draft = await Product.create({ name: 'Secret Parka', code: 'SP-DR', gender: 'men', status: 'draft' });
  await Variant.create({ productId: ctx.draft._id, sku: 'SP-DR-M-BLK', size: 'M', color: 'Black', sellingPrice: 999000, wholesalePrice: 800000, costPrice: 600000, minStock: 5 });
});
afterAll(teardown);

describe('Access matrix: which role may open which list (RBAC / PBAC)', () => {
  // 200 = allowed, 403 = refused. One row per endpoint, one column per role.
  const MATRIX = [
    ['/api/v1/dashboard/summary', { admin: 200, inventory: 200, manager: 200, sales: 200, retailer: 403, dispatch: 403 }],
    ['/api/v1/dashboard/trends', { admin: 200, inventory: 200, manager: 200, sales: 200, retailer: 403, dispatch: 403 }],
    ['/api/v1/stock', { admin: 200, inventory: 200, manager: 200, sales: 200, retailer: 403, dispatch: 403 }],
    ['/api/v1/sales', { admin: 200, inventory: 200, manager: 200, sales: 200, retailer: 403, dispatch: 403 }],
    ['/api/v1/payments', { admin: 200, inventory: 403, manager: 200, sales: 200, retailer: 403, dispatch: 403 }],
    ['/api/v1/retailers', { admin: 200, inventory: 200, manager: 200, sales: 403, retailer: 403, dispatch: 200 }],
    ['/api/v1/receipts', { admin: 200, inventory: 200, manager: 200, sales: 200, retailer: 200, dispatch: 403 }],
    ['/api/v1/dispatches', { admin: 200, inventory: 200, manager: 403, sales: 403, retailer: 403, dispatch: 200 }],
    ['/api/v1/audit', { admin: 200, inventory: 403, manager: 403, sales: 403, retailer: 403, dispatch: 403 }],
    ['/api/v1/users', { admin: 200, inventory: 403, manager: 403, sales: 403, retailer: 403, dispatch: 403 }],
    ['/api/v1/account', { admin: 403, inventory: 403, manager: 403, sales: 403, retailer: 200, dispatch: 403 }],
  ];
  for (const [url, expected] of MATRIX) {
    test(url, async () => {
      for (const [who, status] of Object.entries(expected)) {
        const res = await get(who, url);
        if (res.status !== status) throw new Error(`${who} GET ${url}: expected ${status}, got ${res.status}`);
      }
    });
  }
});

describe('Dashboard summary shows each role only its own data (ABAC)', () => {
  test('a single-shop salesperson gets their own shop on the stock shelf, and nothing about other places', async () => {
    const s = (await get('sales', '/api/v1/dashboard/summary')).body.data;
    // Regression: the shelf used to come back empty for single-shop users.
    expect(ids(s.stock.byLocation)).toEqual([String(ctx.shop._id)]);
    expect(s.stock.byLocation[0].units).toBe(5);
    expect(s.stock.units).toBe(5);
    expect(s.salesByLocationThisMonth.every((r) => r.channel === 'shop' && r.label === 'Gulberg shop')).toBe(true);
    // No retailer:read, so no retailer balances (the card shows an empty state instead).
    expect(s.receivables).toBe(null);
  });

  test('a shop manager sees their own shop and, having retailer:read, the receivables', async () => {
    const s = (await get('manager', '/api/v1/dashboard/summary')).body.data;
    expect(ids(s.stock.byLocation)).toEqual([String(ctx.shop._id)]);
    expect(typeof s.receivables.total).toBe('number');
    expect(s.alerts.map((a) => a.title)).toEqual(['Own shop alert']);
  });

  test('admin and inventory manager see every location', async () => {
    for (const who of ['admin', 'inventory']) {
      const s = (await get(who, '/api/v1/dashboard/summary')).body.data;
      expect(ids(s.stock.byLocation)).toEqual(ids([ctx.wh, ctx.shop, ctx.other]));
      expect(s.stock.units).toBe(17);
      expect(typeof s.receivables.total).toBe('number');
    }
  });

  test('an admin who picks one shop gets only that shop on the shelf', async () => {
    const s = (await get('admin', `/api/v1/dashboard/summary?locationId=${ctx.other._id}`)).body.data;
    expect(ids(s.stock.byLocation)).toEqual([String(ctx.other._id)]);
  });

  test('shop staff cannot ask for another shop\'s figures', async () => {
    expect((await get('sales', `/api/v1/dashboard/summary?locationId=${ctx.other._id}`)).status).toBe(403);
    expect((await get('manager', `/api/v1/dashboard/sales-series?locationId=${ctx.wh._id}`)).status).toBe(403);
  });
});

describe('Trending products follow the same location scope', () => {
  test('shop staff see their own shop\'s sales and stock only', async () => {
    const t = (await get('sales', '/api/v1/dashboard/trends')).body.data;
    const row = t.items.find((r) => String(r._id) === String(ctx.product._id));
    expect(row.previous).toBe(20); // not 40: the other shop's sales are left out
    expect(row.inStock).toBe(5); // not 17: only stock held at the Gulberg shop
    expect(t.scope).toBe('own_locations');
  });

  test('admin sees the whole network', async () => {
    const t = (await get('admin', '/api/v1/dashboard/trends')).body.data;
    const row = t.items.find((r) => String(r._id) === String(ctx.product._id));
    expect(row.previous).toBe(40);
    expect(row.inStock).toBe(17);
  });
});

describe('Lists return only permitted rows', () => {
  test('sales, receipts and stock lists for shop staff hold only their own shop', async () => {
    for (const who of ['sales', 'manager']) {
      const sales = (await get(who, '/api/v1/sales')).body.data;
      expect(sales.length).toBe(1);
      expect(sales.every((s) => s.location === 'Gulberg shop')).toBe(true);
      const receipts = (await get(who, '/api/v1/receipts')).body.data;
      expect(receipts.length).toBe(1);
      expect(receipts.every((r) => String(r.locationId?._id || r.locationId) === String(ctx.shop._id))).toBe(true);
      const stock = (await get(who, '/api/v1/stock')).body;
      expect(stock.meta.locations.map((l) => String(l._id))).toEqual([String(ctx.shop._id)]);
    }
  });

  test('a shop manager\'s notifications come only from their own shop', async () => {
    const n = (await get('manager', '/api/v1/notifications')).body.data;
    expect(n.some((x) => x.title === 'Other shop alert')).toBe(false);
    expect(n.some((x) => x.title === 'Own shop alert')).toBe(true);
  });

  test('a retailer sees no shop sales in receipts', async () => {
    const receipts = (await get('retailer', '/api/v1/receipts')).body.data;
    expect(receipts.length).toBe(0);
  });
});

describe('Catalogue for roles without stock access (retailer, dispatch staff)', () => {
  const names = (rows) => rows.map((r) => r.name).sort();

  test('product list: launched products only, and no stock figures', async () => {
    for (const who of ['retailer', 'dispatch']) {
      for (const url of ['/api/v1/products', '/api/v1/products?status=draft', '/api/v1/products?q=SP-DR']) {
        const res = await get(who, url);
        expect(res.status).toBe(200);
        expect(res.body.data.some((p) => p.name === 'Secret Parka')).toBe(false);
        expect(res.body.data.every((p) => p.stock === null && p.low === null && p.out === null)).toBe(true);
      }
      const meta = (await get(who, '/api/v1/products')).body.meta;
      expect(meta.totalVariants).toBe(2); // the draft's variant is not counted
      expect(Object.values(meta.genderCounts).reduce((a, b) => a + b, 0)).toBe(1);
    }
  });

  test('product detail: a draft is not found, a launched one comes without stock, locations or cost', async () => {
    for (const who of ['retailer', 'dispatch']) {
      expect((await get(who, `/api/v1/products/${ctx.draft._id}`)).status).toBe(404);
      const p = (await get(who, `/api/v1/products/${ctx.product._id}`)).body.data;
      expect(p.canSeeStock).toBe(false);
      expect(p.locations).toEqual([]);
      for (const v of p.variants) {
        expect(v.stock).toBe(null);
        expect(v.total).toBe(null);
        expect(v.minStock).toBeUndefined();
        expect(v.costPrice).toBeUndefined();
      }
    }
  });

  test('variant search: no stock at any location', async () => {
    for (const who of ['retailer', 'dispatch']) {
      expect((await get(who, `/api/v1/variants/search?locationId=${ctx.wh._id}`)).status).toBe(403);
      expect((await get(who, `/api/v1/variants/search?locationId=${ctx.shop._id}`)).status).toBe(403);
      const res = await get(who, '/api/v1/variants/search?q=DJ');
      expect(res.status).toBe(200);
      expect(res.body.data.every((g) => g.variants.every((v) => v.available === 0))).toBe(true);
    }
  });

  test('stock roles are unchanged: they still see drafts and their own stock', async () => {
    const admin = (await get('admin', '/api/v1/products')).body.data;
    expect(names(admin)).toEqual(['Denim Jacket', 'Secret Parka']);
    expect(admin.find((p) => p.name === 'Denim Jacket').stock).toBe(17);
    const sales = (await get('sales', '/api/v1/products')).body.data;
    expect(sales.find((p) => p.name === 'Denim Jacket').stock).toBe(5); // Gulberg shop only
    const draft = (await get('sales', `/api/v1/products/${ctx.draft._id}`));
    expect(draft.status).toBe(200);
  });
});
