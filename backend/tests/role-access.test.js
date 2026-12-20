// Every role gets the same dashboard layout, but only the data its role (RBAC), permissions (PBAC) and
// locations or retailer (ABAC) allow. These tests pin that down so a UI change can't widen access by accident.
const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const { expect } = require('./expect');
const { setup, teardown, login, setStock, request } = require('./helpers');
const Sale = require('../src/modules/sales/sale.model');
const Notification = require('../src/modules/notifications/notification.model');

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
