// Performance and data-retention changes (December 2026): batched low-stock checks, the reference-data cache,
// indexes for the list screens, and how long the audit and AI chat logs are kept.
const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const { expect } = require('./expect');
const { setup, teardown, login, setStock, request } = require('./helpers');
const mongoose = require('mongoose');
const Notification = require('../src/modules/notifications/notification.model');
const notifications = require('../src/modules/notifications/notification.service');
const Location = require('../src/modules/inventory/location.model');
const Category = require('../src/modules/catalog/category.model');
const AuditLog = require('../src/modules/audit/auditLog.model');
const ChatMessage = require('../src/modules/chat/chatMessage.model');
const audit = require('../src/modules/audit/audit.service');
const { retention } = require('../src/config/env');

let ctx; let admin;
beforeAll(async () => {
  ctx = await setup();
  admin = await login(ctx.app, 'admin@t.test');
});
afterAll(teardown);
const api = (method, url) => request(ctx.app)[method](`/api/v1${url}`).set({ Authorization: `Bearer ${admin}` });
const DAY = 864e5;

describe('low-stock check', () => {
  test('handles many pairs in a fixed number of reads and still raises and resolves alerts', async () => {
    await Notification.deleteMany({});
    await setStock(ctx.v1, ctx.shop, 1); // below minStock 5
    await setStock(ctx.v2, ctx.shop, 0);
    await setStock(ctx.v1, ctx.wh, 50); // fine
    const reads = [];
    const listener = (e) => { if (['find', 'aggregate'].includes(e.commandName)) reads.push(e.commandName); };
    const client = mongoose.connection.getClient();
    client.on('commandStarted', listener);
    const pairs = [];
    for (let i = 0; i < 20; i += 1) pairs.push({ variantId: ctx.v1._id, locationId: ctx.shop._id }, { variantId: ctx.v2._id, locationId: ctx.shop._id }, { variantId: ctx.v1._id, locationId: ctx.wh._id });
    await notifications.checkLowStock(pairs);
    client.off('commandStarted', listener);
    expect(reads.length <= 4).toBe(true); // levels, variants, locations, products: not 4 per pair
    const open = await Notification.find({ resolvedAt: null }).lean();
    expect(open.length).toBe(2);
    expect(open.find((n) => n.type === 'out_of_stock').message).toMatch(/Out of stock at Gulberg shop/);
    await setStock(ctx.v1, ctx.shop, 10);
    await notifications.checkLowStock([{ variantId: ctx.v1._id, locationId: ctx.shop._id }]);
    expect(await Notification.countDocuments({ resolvedAt: null })).toBe(1);
  });
});

describe('reference-data cache', () => {
  test('a new or renamed location shows up on the next request', async () => {
    const before = await Location.activeCached();
    expect(await Location.activeCached()).toBe(before); // served from the cache
    const res = await api('post', '/locations').send({ name: 'Lahore outlet', code: 'LHO', type: 'shop' });
    expect(res.status).toBe(201);
    const after = await Location.activeCached();
    expect(after.length).toBe(before.length + 1);
    await api('patch', `/locations/${res.body.data._id}`).send({ status: 'inactive' });
    expect((await Location.activeCached()).length).toBe(before.length);
  });
  test('categories are cached and cleared on write', async () => {
    expect((await api('get', '/categories')).body.data.length).toBe(0);
    await Category.create({ name: 'Jackets' });
    expect((await api('get', '/categories')).body.data.map((c) => c.name)).toEqual(['Jackets']);
  });
});

describe('indexes', () => {
  test('list screens and dashboard filters have indexes', async () => {
    const keys = async (Model) => (await Model.collection.indexes()).map((i) => JSON.stringify(i.key));
    const Sale = require('../src/modules/sales/sale.model');
    const Product = require('../src/modules/catalog/product.model');
    expect((await keys(Sale)).includes(JSON.stringify({ status: 1, createdAt: -1 }))).toBe(true);
    expect((await keys(Product)).includes(JSON.stringify({ status: 1, launchedAt: -1, name: 1 }))).toBe(true);
    expect((await keys(Notification)).includes(JSON.stringify({ roleKeys: 1, resolvedAt: 1, createdAt: -1 }))).toBe(true);
  });
});

describe('retention', () => {
  test('audit rows expire after 6 years, sign-in rows after 1 year, via a TTL index', async () => {
    const actor = { _id: new mongoose.Types.ObjectId(), name: 'Admin', roleKey: 'admin' };
    const row = await audit.record(actor, { action: 'sale.create', entity: 'sales', recordRef: 'S-1' });
    const days = (d) => Math.round((d.expiresAt - d.createdAt) / DAY);
    expect(days(row)).toBe(retention.auditDays);
    const signIn = await audit.record(actor, { action: 'auth.login', entity: 'users' });
    expect(days(signIn)).toBe(retention.auditSecurityDays);
    const ttl = (await AuditLog.collection.indexes()).find((i) => i.key.expiresAt === 1);
    expect(ttl.expireAfterSeconds).toBe(0);
  });
  test('db setup gives old audit rows without a retention date one, from their own date', async () => {
    const old = new Date('2024-01-01T00:00:00Z');
    await AuditLog.collection.insertOne({ action: 'stock.adjust', entity: 'stock_levels', createdAt: old });
    await require('../src/db/setup').setup();
    const row = await AuditLog.findOne({ createdAt: old }).lean();
    expect(row.expiresAt.getTime()).toBe(old.getTime() + retention.auditDays * DAY);
  });
  test('AI chat messages expire after CHAT_RETENTION_DAYS', async () => {
    const m = new ChatMessage({ sessionId: new mongoose.Types.ObjectId(), userId: new mongoose.Types.ObjectId(), role: 'user' });
    expect(Math.round((m.expiresAt - Date.now()) / DAY)).toBe(retention.chatDays);
  });
  test('the retention periods are published for the Privacy policy page', async () => {
    const res = await request(ctx.app).get('/api/v1/legal/retention');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ ...retention, sessionDays: 7 });
  });
});
