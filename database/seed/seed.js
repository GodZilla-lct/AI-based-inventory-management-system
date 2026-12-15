'use strict';
/**
 * Synthetic clothing data for development, demos and the trend calculation.
 * Everything goes through the real services (transactions, ledger, receipts, audit), so the seeded
 * database obeys the same rules as live data and the nightly reconcile finds zero drift.
 *
 *   MONGO_URI="mongodb://127.0.0.1:27017/inventory?replicaSet=rs0" RECEIPT_HMAC_SECRET=... node seed/seed.js --reset [--days 180] [--seed 42]
 *
 * Login for every seeded user: password "Password123!" (development only).
 */
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { randomUUID } = require('crypto');
const M = require('../src/models');
const { setup } = require('../src/db/setup');
const { DEFAULT_ROLES } = require('../src/config/permissions');
const { withTxn } = require('../src/services/tx');
const { applyMovement, dispatchTransfer, receiveTransfer } = require('../src/services/inventory.service');
const { createSale, approveCredit, cancelSale } = require('../src/services/sales.service');
const { recordPayment, confirmPayment } = require('../src/services/payments.service');
const { processReturn } = require('../src/services/returns.service');
const { reconcile } = require('../src/services/reconcile.job');
const { COLORS, COLOR_CODES, PRODUCTS, CATEGORIES, RETAILERS } = require('./catalog');

const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) => a.startsWith('--') ? [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true] : null).filter(Boolean));
const DAYS = Number(args.days || 180);
const URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/inventory?replicaSet=rs0';
process.env.RECEIPT_HMAC_SECRET = process.env.RECEIPT_HMAC_SECRET || 'dev-only-receipt-secret-change-me-0123456789';

// deterministic random numbers, so every run produces the same data
let s = Number(args.seed || 42) >>> 0;
const rand = () => { s += 0x6D2B79F5; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const chance = (p) => rand() < p;
const rupees = (pkr) => pkr * 100; // -> paisa
const round10 = (pkr) => Math.round(pkr / 10) * 10;
function weighted(items, w) { const total = items.reduce((a, x) => a + w(x), 0); let r = rand() * total; for (const x of items) { r -= w(x); if (r <= 0) return x; } return items[items.length - 1]; }

/** Seasonality: winter items peak Nov-Feb, summer items Apr-Aug. */
function seasonFactor(season, date) {
  const m = date.getMonth(); // 0 = Jan
  const winter = [1.6, 1.2, 0.6, 0.25, 0.1, 0.1, 0.1, 0.15, 0.35, 0.8, 1.5, 1.9][m];
  const summer = [0.3, 0.4, 0.8, 1.4, 1.7, 1.8, 1.6, 1.3, 0.9, 0.5, 0.3, 0.25][m];
  return season === 'winter' ? winter : season === 'summer' ? summer : 1;
}

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function main() {
  await mongoose.connect(URI, { autoCreate: false, autoIndex: false, writeConcern: { w: 'majority' } });
  const db = mongoose.connection.db;
  if ((await db.listCollections({ name: 'sales' }).toArray()).length && await db.collection('sales').estimatedDocumentCount()) {
    if (!args.reset) throw new Error('database already has sales; run with --reset to drop it first');
  }
  if (args.reset) { await db.dropDatabase(); log('dropped', db.databaseName); }
  await setup({ log: () => {} });
  log('collections, validators and indexes ready');

  /* ---------- roles, locations, users ---------- */
  const roles = await M.Role.insertMany(DEFAULT_ROLES.map((r) => ({ ...r, isSystem: true })));
  const role = (k) => roles.find((r) => r.key === k);
  const [WH, GLB, GRT] = await M.Location.insertMany([
    { code: 'WH', name: 'Main warehouse', type: 'warehouse', address: { line1: 'Plot 14, Industrial Estate', city: 'Gujrat', province: 'Punjab' }, phone: '053-3520001' },
    { code: 'GLB', name: 'Gulberg shop', type: 'shop', address: { line1: 'Main Boulevard, Gulberg III', city: 'Lahore', province: 'Punjab' }, phone: '042-35710002' },
    { code: 'GRT', name: 'Gujrat shop', type: 'shop', address: { line1: 'GT Road, near Shah Daula', city: 'Gujrat', province: 'Punjab' }, phone: '053-3520003' },
  ]);
  const shops = [GLB, GRT];
  const passwordHash = await bcrypt.hash('Password123!', 10);
  const mk = (name, email, roleKey, locationIds = [], extra = {}) => ({ name, email, passwordHash, roleId: role(roleKey)._id, roleKey, locationIds, defaultLocationId: locationIds[0] || null, ...extra });
  const users = await M.User.insertMany([
    mk('Ayesha Khan', 'admin@demo.pk', 'admin'),
    mk('Bilal Ahmed', 'inventory@demo.pk', 'inventory_manager', [WH._id]),
    mk('Sara Malik', 'sara.glb@demo.pk', 'shop_manager', [GLB._id]),
    mk('Hina Javed', 'hina.grt@demo.pk', 'shop_manager', [GRT._id]),
    mk('Zain Ali', 'zain.glb@demo.pk', 'salesperson', [GLB._id]),
    mk('Usman Tariq', 'usman.grt@demo.pk', 'salesperson', [GRT._id]),
    mk('Former Salesperson', 'former@demo.pk', 'salesperson', [GLB._id], { status: 'inactive' }),
  ]);
  const U = Object.fromEntries(users.map((u) => [u.email.split('@')[0], u]));
  const admin = U.admin; const inv = U.inventory;
  const staffAt = { [GLB._id]: [U['zain.glb'], U['sara.glb']], [GRT._id]: [U['usman.grt'], U['hina.grt']] };
  await M.Location.updateOne({ _id: GLB._id }, { managerId: U['sara.glb']._id });
  await M.Location.updateOne({ _id: GRT._id }, { managerId: U['hina.grt']._id });
  await M.Location.updateOne({ _id: WH._id }, { managerId: inv._id });

  /* ---------- catalogue ---------- */
  const cats = await M.Category.insertMany(CATEGORIES.map(([slug, name], i) => ({ slug, name, sortOrder: i, createdBy: admin._id })));
  const catId = Object.fromEntries(cats.map((c) => [c.slug, c._id]));
  const today = new Date(); today.setHours(20, 0, 0, 0);
  const start = new Date(today.getTime() - DAYS * 864e5);
  const products = []; const variants = [];
  for (const [styleCode, name, cat, gender, season, price, fabric, fit, sizes, colors, launchedAgo] of PRODUCTS) {
    const p = await M.Product.create({
      styleCode, name, categoryId: catId[cat], gender, season, collectionName: season === 'winter' ? 'Winter 26' : season === 'summer' ? 'Summer 26' : 'Essentials',
      attributes: { fabric, fit }, sizeOptions: sizes, colorOptions: colors.map((c) => ({ name: c, hex: COLORS[c] })),
      description: `${name} in ${fabric.toLowerCase()}, ${fit.toLowerCase()} fit.`, tags: [gender, season, cat],
      launchedAt: new Date(today.getTime() - launchedAgo * 864e5), status: 'active', defaultMinStock: 8, createdBy: inv._id,
    });
    p.$locals.popularity = 0.5 + rand() * 1.5;
    products.push(p);
    const costPct = 0.6 + rand() * 0.2;
    for (const size of sizes) {
      for (const color of colors) {
        const sizeBump = size === 'XXL' ? 1.05 : 1;
        const sell = round10(price * sizeBump);
        const cost = round10(sell * costPct);
        const wholesale = Math.max(cost, round10(cost + (sell - cost) * 0.45));
        variants.push({
          productId: p._id, sku: `${styleCode}-${size}-${COLOR_CODES[color]}`, size, color: { name: color, code: COLOR_CODES[color], hex: COLORS[color] },
          sellingPrice: rupees(sell), wholesalePrice: rupees(wholesale), costPrice: rupees(cost),
          minStock: ['M', 'L'].includes(size) ? 10 : 6, reorderQty: 24, productName: name, styleCode, createdBy: inv._id,
          $pop: p.$locals.popularity * (['M', 'L'].includes(size) ? 1.6 : size === 'XXL' || size === 'XS' ? 0.5 : 1), $season: season,
        });
      }
    }
    await M.Product.updateOne({ _id: p._id }, { variantCount: sizes.length * colors.length });
  }
  const meta = variants.map((v) => ({ pop: v.$pop, season: v.$season }));
  const vdocs = await M.Variant.insertMany(variants.map(({ $pop, $season, ...v }) => v));
  vdocs.forEach((v, i) => { v.$locals.pop = meta[i].pop; v.$locals.season = meta[i].season; });
  // the newest wedding kurta is still a draft with no stock, as in the UI design
  log(`${products.length} products, ${vdocs.length} variants`);

  /* ---------- opening stock and first transfers ---------- */
  await withTxn(async (session) => {
    for (const v of vdocs) {
      await applyMovement(session, { variant: v, locationId: WH._id, type: 'opening', quantity: Math.round(120 + v.$locals.pop * 220), ref: { kind: 'opening' }, userId: inv._id, occurredAt: start, unitCost: v.costPrice });
    }
  });
  await M.StockLevel.updateMany({ locationId: WH._id }, { $set: { minStock: 40 } });
  async function replenish(shop, date, force = false) {
    const levels = await M.StockLevel.find({ locationId: shop._id }).lean();
    const have = new Map(levels.map((l) => [String(l.variantId), l.quantity]));
    const lines = [];
    for (const v of vdocs) {
      const sf = seasonFactor(v.$locals.season, date);
      const target = Math.max(4, Math.round(v.$locals.pop * sf * 14));
      const q = have.get(String(v._id)) ?? 0;
      if (force || q < target / 2) if (target - q > 0) lines.push({ variantId: v._id, quantity: target - q });
    }
    if (!lines.length) return 0;
    const whLevels = new Map((await M.StockLevel.find({ locationId: WH._id }).lean()).map((l) => [String(l.variantId), l.quantity]));
    const ok = lines.map((l) => ({ ...l, quantity: Math.min(l.quantity, (whLevels.get(String(l.variantId)) || 0)) })).filter((l) => l.quantity > 0);
    if (!ok.length) return 0;
    for (let i = 0; i < ok.length; i += 60) {
      const chunk = ok.slice(i, i + 60);
      await withTxn(async (session) => {
        const tr = await dispatchTransfer(session, inv, { fromLocationId: WH._id, toLocationId: shop._id, lines: chunk, occurredAt: date, note: 'Weekly replenishment' });
        await receiveTransfer(session, staffAt[shop._id][1], tr._id, {}, new Date(date.getTime() + 3 * 36e5));
      });
    }
    return ok.length;
  }
  for (const shop of shops) await replenish(shop, start, true);
  async function restockWarehouse(date) {
    const low = await M.StockLevel.find({ locationId: WH._id, quantity: { $lt: 60 } }).lean();
    if (!low.length) return 0;
    await withTxn(async (session) => {
      for (const l of low) {
        await applyMovement(session, { variant: l.variantId, locationId: WH._id, type: 'receive', quantity: 150, ref: { kind: 'purchase_order', number: 'Production batch' }, userId: inv._id, occurredAt: date });
      }
    });
    return low.length;
  }
  log('opening stock placed');

  /* ---------- retailers ---------- */
  const retailers = await M.Retailer.insertMany(RETAILERS.map(([businessName, city, contactPerson], i) => ({
    code: `RT-${String(i + 1).padStart(4, '0')}`, businessName, contactPerson, address: { city, province: 'Punjab' },
    phone: `0300-${String(1000000 + i * 7919).slice(0, 7)}`, creditLimit: rupees(pick([300000, 500000, 800000, 1200000, 2000000])),
    creditTermsDays: pick([15, 30, 30, 45]), discountPct: pick([0, 0, 2, 5]), createdBy: admin._id,
  })));
  await M.Counter.updateOne({ _id: 'retailer' }, { $set: { seq: retailers.length } });
  // the first retailer has a portal login (future read-only catalogue)
  await M.User.create(mk('Al-Noor Garments', 'alnoor@demo.pk', 'retailer', [], { retailerId: retailers[0]._id }));
  await M.Retailer.updateOne({ _id: retailers[0]._id }, { $set: { userId: (await M.User.findOne({ email: 'alnoor@demo.pk' }))._id } });

  /* ---------- day-by-day simulation ---------- */
  const later = new Map(); // dayIndex -> [async fn]
  const schedule = (day, fn) => { if (!later.has(day)) later.set(day, []); later.get(day).push(fn); };
  const stats = { shopSales: 0, retailerOrders: 0, payments: 0, returns: 0, cancelled: 0, stockouts: 0, approvals: 0 };
  const NOW = Date.now() - 60e3;
  const at = (date, h, m) => { const d = new Date(date); d.setHours(h, m, int(0, 59), 0); return d.getTime() > NOW ? new Date(NOW - int(1, 600) * 1000) : d; }; // never in the future
  const providerRef = () => `MOCK-${randomUUID().slice(0, 12).toUpperCase()}`;

  for (let day = 0; day <= DAYS; day++) {
    const date = new Date(start.getTime() + day * 864e5);
    const weekend = [0, 6].includes(date.getDay());
    for (const fn of later.get(day) || []) await fn(date).catch(() => {});

    // shop sales
    for (const shop of shops) {
      const n = Math.round((shop.code === 'GLB' ? 13 : 9) * (weekend ? 1.5 : 1) * (0.8 + rand() * 0.4));
      for (let i = 0; i < n; i++) {
        const soldAt = at(date, int(11, 21), int(0, 59));
        const lineCount = weighted([1, 2, 3], (x) => [6, 3, 1][x - 1]);
        const chosen = new Map();
        for (let k = 0; k < lineCount; k++) {
          const v = weighted(vdocs, (x) => x.$locals.pop * seasonFactor(x.$locals.season, date));
          chosen.set(String(v._id), { v, quantity: chance(0.85) ? 1 : 2 });
        }
        const lines = [...chosen.values()].map(({ v, quantity }) => ({ variantId: v._id, quantity, discount: chance(0.1) ? Math.round(v.sellingPrice * quantity * 0.1) : 0 }));
        const total = [...chosen.values()].reduce((a, { v, quantity }) => a + v.sellingPrice * quantity, 0) - lines.reduce((a, l) => a + l.discount, 0);
        const method = weighted(['cash', 'card', 'jazzcash', 'easypaisa'], (x) => ({ cash: 65, card: 15, jazzcash: 10, easypaisa: 10 })[x]);
        const digital = ['jazzcash', 'easypaisa'].includes(method);
        const seller = pick(staffAt[shop._id]);
        try {
          const { sale } = await createSale(seller, {
            channel: 'shop', locationId: shop._id, lines, soldAt, idempotencyKey: randomUUID(),
            customer: chance(0.3) ? { name: pick(['Ali', 'Fatima', 'Ahmed', 'Maryam', 'Hassan', 'Zara', 'Omar', 'Ayesha']), phone: `03${int(0, 4)}${int(10000000, 99999999)}` } : undefined,
            payment: { method, amount: total, idempotencyKey: randomUUID(), paidAt: soldAt, ...(digital ? { provider: 'mock', providerRef: providerRef(), providerVerified: true } : {}), ...(method === 'card' ? { reference: `POS-${int(100000, 999999)}` } : {}) },
          });
          stats.shopSales++; stats.payments++;
          if (chance(0.015)) {
            const line = pick(sale.lines);
            schedule(day + int(1, 6), (d) => processReturn(staffAt[shop._id][1], { saleId: sale._id, returnedAt: at(d, 15, 0),
              lines: [{ saleLineId: line._id, quantity: 1, condition: chance(0.85) ? 'restockable' : 'damaged', reason: pick(['Size too small', 'Size too large', 'Colour different from photo', 'Stitching fault']) }],
              idempotencyKey: randomUUID() }).then(() => { stats.returns++; }));
          }
        } catch (e) {
          if (e.code === 'INSUFFICIENT_STOCK') stats.stockouts++; else throw e;
        }
      }
    }

    // retailer orders (about 2 every 3 days, fewer on Sundays)
    if (date.getDay() !== 0 && chance(0.7)) {
      const r = pick(retailers);
      const lineCount = int(4, 10);
      const chosen = new Map();
      for (let k = 0; k < lineCount; k++) {
        const v = weighted(vdocs, (x) => x.$locals.pop * seasonFactor(x.$locals.season, new Date(date.getTime() + 20 * 864e5)));
        chosen.set(String(v._id), { variantId: v._id, quantity: pick([6, 12, 12, 18, 24]) });
      }
      const soldAt = at(date, int(10, 17), 0);
      try {
        let { sale } = await createSale(pick([admin, inv]), { channel: 'retailer', locationId: WH._id, retailerId: r._id, lines: [...chosen.values()], soldAt, idempotencyKey: randomUUID() });
        stats.retailerOrders++;
        if (sale.status === 'pending_approval') {
          if (chance(0.7) && day < DAYS - 2) { schedule(day + 1, () => approveCredit(admin, sale._id, 'Approved by owner').then(() => { stats.approvals++; })); }
          continue;
        }
        const total = sale.total;
        const plan = weighted(['full', 'partial', 'cod', 'credit', 'cancel'], (x) => ({ full: 35, partial: 30, cod: 15, credit: 17, cancel: 3 })[x]);
        const pay = (d, amount, method, extra = {}) => recordPayment(admin, sale._id, { method, amount, idempotencyKey: randomUUID(), paidAt: at(d, 12, 0), reference: method === 'bank_transfer' ? `HBL-${int(100000, 999999)}` : undefined, ...extra })
          .then(async (res) => { stats.payments++; if (res.payment.status === 'pending' && method === 'bank_transfer') await confirmPayment(admin, res.payment._id); });
        if (plan === 'full') schedule(day + int(0, 3), (d) => pay(d, total, 'bank_transfer'));
        if (plan === 'partial') {
          const first = Math.round(total * pick([0.3, 0.4, 0.5]) / 100) * 100;
          schedule(day, (d) => pay(d, first, pick(['cash', 'bank_transfer'])));
          schedule(day + int(10, 40), async (d) => { const s2 = await M.Sale.findById(sale._id).lean(); if (s2.balanceDue - s2.amountPending > 0) await pay(d, s2.balanceDue - s2.amountPending, 'bank_transfer'); });
        }
        if (plan === 'cod') {
          schedule(day, async (d) => {
            const res = await recordPayment(admin, sale._id, { method: 'cod', amount: total, idempotencyKey: randomUUID(), paidAt: at(d, 12, 0) });
            stats.payments++;
            schedule(day + int(3, 6), () => confirmPayment(admin, res.payment._id));
          });
        }
        if (plan === 'cancel') schedule(day + 1, () => cancelSale(admin, sale._id, 'Retailer cancelled before dispatch').then(() => { stats.cancelled++; }));
        if (chance(0.04)) {
          const line = pick(sale.lines);
          schedule(day + int(5, 15), (d) => processReturn(inv, { saleId: sale._id, locationId: WH._id, returnedAt: at(d, 11, 0),
            lines: [{ saleLineId: line._id, quantity: Math.min(line.quantity, 6), condition: chance(0.6) ? 'restockable' : 'damaged', reason: 'Defective stitching on batch' }],
            idempotencyKey: randomUUID() }).then(() => { stats.returns++; }));
        }
      } catch (e) {
        if (e.code === 'INSUFFICIENT_STOCK') stats.stockouts++; else throw e;
      }
    }

    if (day % 7 === 6) for (const shop of shops) await replenish(shop, at(date, 9, 0));
    if (day % 30 === 15) await restockWarehouse(at(date, 9, 0));
    if (day % 30 === 0) log(`day ${day}/${DAYS} ${date.toISOString().slice(0, 10)} · ${stats.shopSales} shop sales · ${stats.retailerOrders} retailer orders`);
  }

  // leave a few items low for the demo (sell them down at Gujrat)
  for (const sku of ['LK-PR-M-IND', 'CP-PK-S-WHT', 'FH-BS-XL-OLV', 'DJ-CL-L-BLK']) {
    const v = vdocs.find((x) => x.sku === sku);
    if (!v) continue;
    const lvl = await M.StockLevel.findOne({ variantId: v._id, locationId: GRT._id }).lean();
    const keep = sku.startsWith('FH') || sku.startsWith('DJ') ? 0 : int(2, 6);
    if (lvl && lvl.quantity > keep) {
      await withTxn((session) => applyMovement(session, { variant: v, locationId: GRT._id, type: 'adjustment_out', quantity: keep - lvl.quantity, reason: 'count_correction', note: 'Stock count, demo data', ref: { kind: 'adjustment' }, userId: U['hina.grt']._id }));
    }
  }

  /* ---------- future modules: a few rows so the screens have data ---------- */
  const recentOrders = await M.Sale.find({ channel: 'retailer', status: { $in: ['confirmed', 'completed'] } }).sort({ soldAt: -1 }).limit(8).lean();
  const flow = ['processing', 'packed', 'dispatched', 'in_transit', 'delivered'];
  for (const [i, o] of recentOrders.entries()) {
    const reached = flow.slice(0, Math.min(flow.length, 1 + (i % flow.length)));
    const number = await M.Counter.next('dispatch');
    const r = retailers.find((x) => x._id.equals(o.retailerId));
    await M.Dispatch.create({
      number, source: { kind: 'sale', id: o._id, number: o.number }, fromLocationId: WH._id,
      destination: { kind: 'retailer', retailerId: o.retailerId, name: r.businessName, city: r.address.city, phone: r.phone },
      lines: o.lines.map((l) => ({ variantId: l.variantId, sku: l.sku, quantity: l.quantity })),
      courier: { name: pick(['TCS', 'Leopards', 'M&P']), trackingNo: `TRK${int(10000000, 99999999)}` },
      status: reached[reached.length - 1], statusHistory: reached.map((st, k) => ({ status: st, at: new Date(o.soldAt.getTime() + k * 864e5), by: inv._id })),
      createdBy: inv._id,
    });
    const fs = { processing: 'pending', packed: 'packed', dispatched: 'dispatched', in_transit: 'dispatched', delivered: 'delivered' }[reached[reached.length - 1]];
    await M.Sale.updateOne({ _id: o._id }, { $set: { fulfilmentStatus: fs } });
  }
  const chat = await M.ChatSession.create({ userId: U['usman.grt']._id, title: 'Lawn Kurta stock', model: 'qwen2.5:7b', messageCount: 4 });
  await M.ChatMessage.insertMany([
    { sessionId: chat._id, userId: chat.userId, role: 'user', content: 'How many Lawn Kurtas in M are at Gujrat shop?' },
    { sessionId: chat._id, userId: chat.userId, role: 'assistant', content: 'Which colour? Lawn Kurta, Printed comes in Indigo, Maroon and Ivory.', toolCall: { outcome: 'needs_clarification' } },
    { sessionId: chat._id, userId: chat.userId, role: 'user', content: 'Indigo' },
    { sessionId: chat._id, userId: chat.userId, role: 'tool', toolCall: { name: 'get_stock', args: { product: 'Lawn Kurta, Printed', size: 'M', color: 'Indigo', location: 'GRT' }, outcome: 'ok', resultSummary: 'GRT quantity below minimum' } },
  ]);
  await M.Supplier.insertMany([
    { code: 'SUP-001', name: 'Faisalabad Textile Mills', city: 'Faisalabad', supplies: ['fabric'], createdBy: admin._id },
    { code: 'SUP-002', name: 'Gujrat Stitching Unit', city: 'Gujrat', supplies: ['stitching'], createdBy: admin._id },
  ]);
  await M.Setting.insertMany([
    { key: 'currency', value: 'PKR' }, { key: 'taxRatePct', value: 0 }, { key: 'maxDiscountPctWithoutManager', value: 10 },
    { key: 'creditWarnPct', value: 80 }, { key: 'trendMinUnits', value: 10 }, { key: 'trendWindowDays', value: 30 },
    { key: 'reconcileAutoFix', value: false }, { key: 'lowStockScanCron', value: '0 * * * *' },
    { key: 'receiptFooter', value: 'Thank you for shopping with us. Exchanges within 7 days with receipt.' },
  ].map((x) => ({ ...x, createdBy: admin._id })));

  /* ---------- trend cache (same formula the AI service will use) ---------- */
  const end = today; const mid = new Date(end - 30 * 864e5); const begin = new Date(end - 60 * 864e5);
  const rows = await M.Sale.aggregate([
    { $match: { channel: 'shop', status: { $in: ['confirmed', 'completed'] }, soldAt: { $gte: begin, $lte: end } } }, // shop sales = end-customer demand; bulk retailer orders would add noise
    { $unwind: '$lines' },
    { $group: { _id: '$lines.productId', recent: { $sum: { $cond: [{ $gte: ['$soldAt', mid] }, { $subtract: ['$lines.quantity', '$lines.returnedQty'] }, 0] } }, previous: { $sum: { $cond: [{ $lt: ['$soldAt', mid] }, { $subtract: ['$lines.quantity', '$lines.returnedQty'] }, 0] } } } },
  ]);
  const MIN = 10;
  const trend = rows.map((r) => ({ ...r, eligible: r.previous >= MIN && r.recent + r.previous >= 2 * MIN, growth: r.previous ? Math.round(((r.recent - r.previous) / r.previous) * 1000) / 10 : null }))
    .sort((a, b) => (b.eligible - a.eligible) || ((b.growth ?? -1e9) - (a.growth ?? -1e9)) || (b.recent + b.previous - a.recent - a.previous));
  const run = await M.JobRun.create({ type: 'trend_refresh', runKey: `trend_refresh:${end.toISOString().slice(0, 10)}`, status: 'succeeded', finishedAt: new Date(), dataAsOf: end, stats: { created: trend.length } });
  let rank = 0;
  await M.TrendCache.insertMany(trend.map((t) => ({
    scope: 'product', channel: 'shop', refId: t._id, productId: t._id, label: products.find((p) => p._id.equals(t._id)).name, periodEnd: end,
    recentUnits: t.recent, previousUnits: t.previous, growthPct: t.growth, eligible: t.eligible, rank: t.eligible ? ++rank : null, runId: run._id, generatedAt: end,
  })));

  const recon = await reconcile({ now: new Date() });
  const counts = {};
  for (const [name, Model] of Object.entries(M)) counts[Model.collection.collectionName] = await Model.estimatedDocumentCount();
  log('stats', stats);
  log('reconcile mismatches:', recon.stats.mismatched);
  console.table(counts);
  console.log('\nTop 5 trending in shops (last 30 days vs previous 30):');
  for (const t of trend.filter((x) => x.eligible).slice(0, 5)) console.log(`  ${products.find((p) => p._id.equals(t._id)).name.padEnd(28)} ${String(t.previous).padStart(5)} -> ${String(t.recent).padStart(5)}  ${t.growth > 0 ? '+' : ''}${t.growth}%`);
  console.log('\nLogins (password Password123!):', users.map((u) => `${u.email} (${u.roleKey})`).join(', '), ', alnoor@demo.pk (retailer)');
  await mongoose.disconnect();
}

main().catch(async (e) => { console.error(e); await mongoose.disconnect(); process.exit(1); });
