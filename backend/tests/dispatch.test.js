// Dispatch: every retailer order gets a delivery record with driver, vehicle, route, ETA and a status history.
const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const { expect } = require('./expect');
const { setup, teardown, login, setStock, request } = require('./helpers');
const Location = require('../src/modules/inventory/location.model');
const Dispatch = require('../src/modules/dispatch/dispatch.model');
const Sale = require('../src/modules/sales/sale.model');
const AuditLog = require('../src/modules/audit/auditLog.model');
const { planRoute } = require('../src/modules/dispatch/geo');

let ctx; let admin; let disp; let sales; let ret;
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const call = (method, token, url, body) => { const r = request(ctx.app)[method](url).set(auth(token)); return body ? r.send(body) : r; };
const order = async (qty = 3) => {
  const res = await call('post', admin, '/api/v1/sales/retailer-orders', { retailerId: String(ctx.retailer._id), items: [{ variantId: String(ctx.v1._id), quantity: qty }] });
  expect(res.status).toBe(201);
  return res.body.data;
};
const dispatchFor = async (saleId) => {
  const res = await call('get', disp, `/api/v1/dispatches?saleId=${saleId}`);
  expect(res.status).toBe(200);
  return res.body.data[0];
};
const crew = { driver: { name: 'Imran Khan', phone: '0300-1234567' }, vehicle: { plate: 'lea-4521', type: 'Shehzore' } };

beforeAll(async () => {
  ctx = await setup();
  await Location.updateOne({ _id: ctx.wh._id }, { $set: { city: 'Lahore' } });
  await setStock(ctx.v1, ctx.wh, 200);
  [admin, disp, sales, ret] = await Promise.all(['admin@t.test', 'dispatch@t.test', 'sales@t.test', 'ret@t.test'].map((e) => login(ctx.app, e)));
});
afterAll(teardown);

describe('Dispatch records', () => {
  test('a retailer order creates a confirmed delivery on the warehouse → retailer lane', async () => {
    const o = await order();
    const d = await dispatchFor(o._id);
    expect(d.number).toMatch(/^DSP-\d{4}$/);
    expect(d.status).toBe('confirmed');
    expect(d.saleNumber).toBe(o.number);
    expect(d.route.from.city).toBe('Lahore');
    expect(d.route.to.city).toBe('Sialkot');
    expect(d.route.distanceKm).toBe(planRoute('Lahore', 'Sialkot').distanceKm);
    expect(d.route.distanceKm).toBeGreaterThan(100);
    expect(d.history.length).toBe(1);
    expect(d.progress).toBe(0);
  });

  test('the truck cannot leave without a driver and a vehicle', async () => {
    const d = await dispatchFor((await order())._id);
    const res = await call('post', disp, `/api/v1/dispatches/${d._id}/status`, { status: 'dispatched' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('DRIVER_REQUIRED');
  });

  test('dispatch staff run a delivery end to end; the order follows and times are recorded', async () => {
    const o = await order();
    const d = await dispatchFor(o._id);
    const a = await call('patch', disp, `/api/v1/dispatches/${d._id}`, crew);
    expect(a.status).toBe(200);
    expect(a.body.data.vehicle.plate).toBe('LEA-4521');

    expect((await call('post', disp, `/api/v1/dispatches/${d._id}/status`, { status: 'packed' })).status).toBe(200);
    const out = await call('post', disp, `/api/v1/dispatches/${d._id}/status`, { status: 'dispatched', note: 'Left gate 2' });
    expect(out.status).toBe(200);
    const od = out.body.data;
    const planned = new Date(od.dispatchedAt).getTime() + od.route.durationMin * 60000;
    expect(new Date(od.eta).getTime()).toBe(planned);
    expect(od.active).toBe(true);
    expect((await Sale.findById(o._id).lean()).dispatchStatus).toBe('dispatched');

    // Halfway through the trip the simulated truck is about halfway along the lane
    await Dispatch.updateOne({ _id: d._id }, { $set: { dispatchedAt: new Date(Date.now() - 60 * 60000), eta: new Date(Date.now() + 60 * 60000) } });
    const mid = (await call('get', disp, `/api/v1/dispatches/${d._id}`)).body.data;
    expect(Math.abs(mid.progress - 0.5) < 0.02).toBe(true);
    expect(mid.late).toBe(false);

    const done = await call('post', disp, `/api/v1/dispatches/${d._id}/status`, { status: 'delivered' });
    expect(done.status).toBe(200);
    expect(done.body.data.onTime).toBe(true);
    expect(done.body.data.deliveryMinutes).toBe(60);
    expect(done.body.data.progress).toBe(1);
    expect(done.body.data.history.map((h) => h.status)).toEqual(['confirmed', 'packed', 'dispatched', 'delivered']);
    expect(done.body.data.history[2].note).toBe('Left gate 2');
    expect((await Sale.findById(o._id).lean()).dispatchStatus).toBe('delivered');
    expect(await AuditLog.countDocuments({ entity: 'dispatches', recordId: d._id })).toBe(4); // assign + 3 moves
  });

  test('a late truck is flagged and a late delivery is not on time', async () => {
    const d = await dispatchFor((await order())._id);
    await call('patch', disp, `/api/v1/dispatches/${d._id}`, crew);
    await call('post', disp, `/api/v1/dispatches/${d._id}/status`, { status: 'dispatched' });
    await Dispatch.updateOne({ _id: d._id }, { $set: { dispatchedAt: new Date(Date.now() - 5 * 3600000), eta: new Date(Date.now() - 3600000) } });
    const now = (await call('get', disp, `/api/v1/dispatches/${d._id}`)).body.data;
    expect(now.late).toBe(true);
    expect(now.progress).toBe(0.98);
    const done = await call('post', disp, `/api/v1/dispatches/${d._id}/status`, { status: 'delivered' });
    expect(done.body.data.onTime).toBe(false);
  });

  test('steps cannot be skipped or reversed', async () => {
    const d = await dispatchFor((await order())._id);
    const skip = await call('post', disp, `/api/v1/dispatches/${d._id}/status`, { status: 'delivered' });
    expect(skip.status).toBe(409);
    expect(skip.body.error.code).toBe('BAD_TRANSITION');
    await call('post', disp, `/api/v1/dispatches/${d._id}/status`, { status: 'packed' });
    const back = await call('post', disp, `/api/v1/dispatches/${d._id}/status`, { status: 'confirmed' });
    expect(back.status).toBe(400); // not a status you can move to
  });

  test('cancelling the order closes its delivery as returned', async () => {
    const o = await order();
    const c = await call('post', admin, `/api/v1/sales/${o._id}/cancel`, { reason: 'Retailer changed mind' });
    expect(c.status).toBe(200);
    const d = await dispatchFor(o._id);
    expect(d.status).toBe('returned');
    expect(d.history.at(-1).note).toMatch(/Retailer changed mind/);
    const again = await call('post', disp, `/api/v1/dispatches/${d._id}/status`, { status: 'packed' });
    expect(again.status).toBe(409);
  });

  test('the older /sales/:id/dispatch endpoint creates a record for orders that have none', async () => {
    const o = await order();
    await Dispatch.deleteOne({ saleId: o._id });
    const res = await call('patch', admin, `/api/v1/sales/${o._id}/dispatch`, { status: 'packed' });
    expect(res.status).toBe(200);
    expect(res.body.data.dispatchStatus).toBe('packed');
    const d = await dispatchFor(o._id);
    expect(d.status).toBe('packed');
    expect(Boolean(d.packedAt)).toBe(true);
  });

  test('lanes summarise deliveries per retailer', async () => {
    const res = await call('get', disp, '/api/v1/dispatches/lanes');
    expect(res.status).toBe(200);
    const lane = res.body.data.find((l) => String(l.retailerId) === String(ctx.retailer._id));
    expect(lane.delivered).toBe(2);
    expect(lane.onTimeRate).toBe(0.5);
    expect(lane.route.to.city).toBe('Sialkot');
    expect(lane.total).toBeGreaterThan(lane.delivered);
  });

  test('active filter returns only trucks still to arrive', async () => {
    const res = await call('get', disp, '/api/v1/dispatches?active=1');
    expect(res.body.data.every((d) => ['confirmed', 'packed', 'dispatched'].includes(d.status))).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);
  });
});

describe('Dispatch permissions', () => {
  test('a salesperson cannot see or move deliveries', async () => {
    expect((await call('get', sales, '/api/v1/dispatches')).status).toBe(403);
    const d = await Dispatch.findOne({ status: 'confirmed' }).lean();
    expect((await call('post', sales, `/api/v1/dispatches/${d._id}/status`, { status: 'packed' })).status).toBe(403);
    expect((await call('patch', sales, `/api/v1/sales/${d.saleId}/dispatch`, { status: 'packed' })).status).toBe(403);
  });

  test('dispatch staff cannot touch money or stock', async () => {
    expect((await call('get', disp, '/api/v1/payments')).status).toBe(403);
    expect((await call('get', disp, '/api/v1/sales')).status).toBe(403);
    expect((await call('post', disp, '/api/v1/sales/retailer-orders', { retailerId: String(ctx.retailer._id), items: [{ variantId: String(ctx.v1._id), quantity: 1 }] })).status).toBe(403);
  });

  test('a retailer sees its own delivery history on its account, with driver name but no phone', async () => {
    expect((await call('get', ret, '/api/v1/dispatches')).status).toBe(403);
    const acc = await call('get', ret, '/api/v1/account');
    expect(acc.status).toBe(200);
    const { deliveries } = acc.body.data;
    expect(deliveries.length).toBe(await Dispatch.countDocuments({ retailerId: ctx.retailer._id }));
    const delivered = deliveries.find((d) => d.status === 'delivered');
    expect(delivered.driver.name).toBe('Imran Khan');
    expect(delivered.driver.phone).toBeUndefined();
    expect(typeof delivered.deliveryMinutes).toBe('number');
  });
});
