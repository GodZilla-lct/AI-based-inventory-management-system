const mongoose = require('mongoose');
const { hasAllLocations, assertLocationAccess } = require('../../middleware/scope');
const Sale = require('../sales/sale.model');
const StockLevel = require('../inventory/stockLevel.model');
const Location = require('../inventory/location.model');
const Retailer = require('../parties/retailer.model');
const Variant = require('../catalog/variant.model');
const notifications = require('../notifications/notification.service');

const ApiError = require('../../utils/ApiError');
const { DAY, startOfDayPK, startOfMonthPK, reportRange } = require('../../utils/time');
// Revenue is net of returns.
const NET = { $subtract: ['$total', { $ifNull: ['$returnedAmount', 0] }] };
const startOfDay = startOfDayPK;
const oids = (ids) => ids.map((i) => new mongoose.Types.ObjectId(String(i)));

function scope(user, locationId) {
  if (locationId) {
    assertLocationAccess(user, locationId); // a shop user cannot ask for another shop's figures
    return { locationId: new mongoose.Types.ObjectId(String(locationId)) };
  }
  if (!hasAllLocations(user)) return { locationId: { $in: oids(user.locationIds) } };
  return {};
}

async function salesBetween(match, from, to) {
  const [r] = await Sale.aggregate([
    { $match: { ...match, status: 'completed', createdAt: { $gte: from, $lt: to } } },
    { $group: { _id: null, total: { $sum: NET }, count: { $sum: 1 }, items: { $sum: '$itemCount' } } },
  ]);
  return r || { total: 0, count: 0, items: 0 };
}

async function summary(user, { locationId } = {}) {
  const match = scope(user, locationId);
  const today = startOfDay();
  const now = new Date();
  const monthStart = startOfMonthPK(now);
  const stockMatch = match.locationId ? { locationId: match.locationId } : {};
  // The locations whose stock these cards may show: the one asked for, the user's own shops, or all of them.
  const visibleLoc = (id) => {
    if (!match.locationId) return true;
    if (match.locationId.$in) return match.locationId.$in.some((x) => String(x) === String(id));
    return String(match.locationId) === String(id);
  };
  // Receivables are every retailer's balance, so only roles that may read retailers get them (PBAC).
  const seesRetailers = user.permissions.has('retailer:read');
  // The cards are independent, so every query runs at once (one round trip instead of ten in a row).
  const [todayS, yesterdayS, hourly, locations, stockByLoc, variantCount, lowAgg, recv, alertList, byLocation] = await Promise.all([
    salesBetween(match, today, new Date(today.getTime() + DAY)),
    salesBetween(match, new Date(today.getTime() - DAY), new Date(now.getTime() - DAY)), // same time yesterday
    // hourly sparkline for today
    Sale.aggregate([
      { $match: { ...match, status: 'completed', createdAt: { $gte: today } } },
      { $group: { _id: { $hour: { date: '$createdAt', timezone: 'Asia/Karachi' } }, total: { $sum: NET } } }, { $sort: { _id: 1 } },
    ]),
    Location.activeCached(),
    StockLevel.aggregate([{ $match: stockMatch }, { $group: { _id: '$locationId', units: { $sum: '$quantity' } } }]),
    // Variants the in-scope locations carry (the whole catalogue for all-location users).
    match.locationId
      ? StockLevel.aggregate([
        { $match: stockMatch }, { $group: { _id: '$variantId' } },
        { $lookup: { from: 'variants', localField: '_id', foreignField: '_id', as: 'v' } }, { $match: { 'v.status': 'active' } }, { $count: 'n' },
      ]).then((r) => r[0]?.n || 0)
      : Variant.countDocuments({ status: 'active' }),
    // Low stock per (variant, location) within scope
    StockLevel.aggregate([
      { $match: stockMatch },
      { $lookup: { from: 'variants', localField: 'variantId', foreignField: '_id', as: 'v' } }, { $unwind: '$v' },
      { $match: { 'v.status': 'active', $expr: { $lt: ['$quantity', '$v.minStock'] } } },
      { $group: { _id: null, out: { $sum: { $cond: [{ $eq: ['$quantity', 0] }, 1, 0] } }, low: { $sum: { $cond: [{ $gt: ['$quantity', 0] }, 1, 0] } } } },
    ]),
    !seesRetailers ? null : Retailer.aggregate([{ $match: { status: 'active' } }, { $group: { _id: null, total: { $sum: { $max: ['$balance', 0] } }, onCredit: { $sum: { $cond: [{ $gt: ['$balance', 0] }, 1, 0] } }, overLimit: { $sum: { $cond: [{ $gt: ['$balance', '$creditLimit'] }, 1, 0] } } } }]),
    notifications.listFor(user),
    Sale.aggregate([
      { $match: { ...match, status: 'completed', createdAt: { $gte: monthStart } } },
      { $group: { _id: { channel: '$channel', locationId: '$locationId' }, total: { $sum: NET } } },
    ]),
  ]);
  const stockTotal = stockByLoc.reduce((s, r) => s + r.units, 0);
  const alerts = alertList.items.slice(0, 6);
  const locName = new Map(locations.map((l) => [String(l._id), l.name]));
  const unitsAt = new Map(stockByLoc.map((r) => [String(r._id), r.units]));

  const byLocRows = [];
  const retailerTotal = byLocation.filter((r) => r._id.channel === 'retailer').reduce((s, r) => s + r.total, 0);
  if (retailerTotal) byLocRows.push({ label: 'Retailers', total: retailerTotal, channel: 'retailer' });
  for (const r of byLocation.filter((x) => x._id.channel === 'shop')) {
    byLocRows.push({ label: locName.get(String(r._id.locationId)) || 'Shop', total: r.total, channel: 'shop' });
  }
  byLocRows.sort((a, b) => b.total - a.total);

  return {
    asOf: now,
    salesToday: { ...todayS, yesterday: yesterdayS.total, yesterdayCount: yesterdayS.count, changePct: yesterdayS.total ? Math.round(((todayS.total - yesterdayS.total) / yesterdayS.total) * 100) : null, hourly: hourly.map((h) => ({ hour: h._id, total: h.total })) },
    stock: {
      units: stockTotal, variants: variantCount,
      // Filter before mapping: a shop user must not learn other locations' names or units from this list.
      byLocation: locations.filter((l) => visibleLoc(l._id)).map((l) => ({ _id: l._id, name: l.name, type: l.type, units: unitsAt.get(String(l._id)) || 0 })),
    },
    lowStock: { out: lowAgg[0]?.out || 0, low: lowAgg[0]?.low || 0 },
    receivables: seesRetailers ? (recv[0] || { total: 0, onCredit: 0, overLimit: 0 }) : null,
    alerts,
    salesByLocationThisMonth: byLocRows,
  };
}

async function salesSeries(user, { days = 14, locationId } = {}) {
  const n = Math.min(90, Math.max(1, Number(days)));
  const match = scope(user, locationId);
  const from = startOfDay(new Date(Date.now() - (n - 1) * DAY));
  const rows = await Sale.aggregate([
    { $match: { ...match, status: 'completed', createdAt: { $gte: from } } },
    { $group: { _id: { d: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Karachi' } }, c: '$channel' }, total: { $sum: NET }, count: { $sum: 1 } } },
  ]);
  const at = new Map(rows.map((r) => [`${r._id.d}|${r._id.c}`, r]));
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const d = new Date(from.getTime() + i * DAY);
    const key = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
    const shop = at.get(`${key}|shop`);
    const ret = at.get(`${key}|retailer`);
    out.push({ date: key, shop: shop?.total || 0, retailer: ret?.total || 0, shopCount: shop?.count || 0, retailerCount: ret?.count || 0 });
  }
  return out;
}

/**
 * Trend estimate (computed live until the FastAPI job fills trend_cache):
 * growth % = (units last 30 days - units previous 30 days) / previous 30 days.
 * Products under MIN_VOLUME units in the previous window are skipped so 1 -> 3 sales is not "+200%".
 */
const MIN_VOLUME = 20;
async function trending(user, { limit = 8 } = {}) {
  const now = Date.now();
  // Shop staff see what sells in their own shops and the stock they hold there, not the whole network's.
  const own = hasAllLocations(user) ? null : oids(user.locationIds);
  const recentFrom = new Date(now - 30 * DAY);
  const prevFrom = new Date(now - 60 * DAY);
  const rows = await Sale.aggregate([
    { $match: { status: 'completed', createdAt: { $gte: prevFrom }, ...(own ? { locationId: { $in: own } } : {}) } },
    { $unwind: '$lineItems' },
    { $group: {
      _id: '$lineItems.productId',
      recent: { $sum: { $cond: [{ $gte: ['$createdAt', recentFrom] }, '$lineItems.quantity', 0] } },
      previous: { $sum: { $cond: [{ $lt: ['$createdAt', recentFrom] }, '$lineItems.quantity', 0] } },
    } },
    { $match: { previous: { $gte: MIN_VOLUME } } },
    { $addFields: { growthPct: { $round: [{ $multiply: [{ $divide: [{ $subtract: ['$recent', '$previous'] }, '$previous'] }, 100] }, 0] } } },
    { $sort: { growthPct: -1, recent: -1 } },
    { $limit: Number(limit) },
    { $lookup: { from: 'products', localField: '_id', foreignField: '_id', as: 'p' } }, { $unwind: '$p' },
    { $lookup: own
      ? { from: 'stock_levels', let: { pid: '$_id' }, pipeline: [{ $match: { $expr: { $and: [{ $eq: ['$productId', '$$pid'] }, { $in: ['$locationId', own] }] } } }], as: 'lv' }
      : { from: 'stock_levels', localField: '_id', foreignField: 'productId', as: 'lv' } },
    { $project: { name: '$p.name', code: '$p.code', recent: 1, previous: 1, growthPct: 1, inStock: { $sum: '$lv.quantity' } } },
  ]);
  return { items: rows, scope: own ? 'own_locations' : 'all', basis: `${own ? 'Your shop only. ' : ''}Units sold in the last 30 days vs the 30 days before. Products under ${MIN_VOLUME} units are skipped. An estimate, not a guarantee.` };
}

/** Live reports (stock by variant/location and sales by day) for the Insights screen. */
async function salesReport(user, { from, to, channel }) {
  const match = { ...scope(user), status: 'completed' };
  const { from: f, to: t } = reportRange({ from, to });
  if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime())) throw ApiError.badRequest('BAD_DATE', 'Use dates like 2026-12-01.');
  match.createdAt = { $gte: f, $lt: t };
  if (channel) match.channel = channel;
  const [byProduct, totalsRow] = await Promise.all([
    Sale.aggregate([
      { $match: match }, { $unwind: '$lineItems' },
      // Returned pieces come off units, revenue (pro rata of the line total) and cost, so profit is not overstated.
      { $addFields: { kept: { $subtract: ['$lineItems.quantity', { $ifNull: ['$lineItems.returnedQty', 0] }] } } },
      { $group: {
        _id: '$lineItems.productId',
        units: { $sum: '$kept' },
        returnedUnits: { $sum: { $ifNull: ['$lineItems.returnedQty', 0] } },
        revenue: { $sum: { $round: [{ $divide: [{ $multiply: ['$lineItems.lineTotal', '$kept'] }, '$lineItems.quantity'] }, 0] } },
        cost: { $sum: { $multiply: ['$lineItems.unitCost', '$kept'] } },
      } },
      { $lookup: { from: 'products', localField: '_id', foreignField: '_id', as: 'p' } }, { $unwind: '$p' },
      { $project: { name: '$p.name', code: '$p.code', units: 1, returnedUnits: 1, revenue: 1, cost: 1 } }, { $sort: { revenue: -1 } }, { $limit: 100 },
    ]),
    Sale.aggregate([{ $match: match }, { $group: { _id: '$channel', revenue: { $sum: NET }, orders: { $sum: 1 }, units: { $sum: '$itemCount' } } }]),
  ]);
  const showCost = user.permissions.has('product:view_cost');
  return {
    from: f, to: t,
    basis: 'Completed (not cancelled) sales by creation date, in Pakistan time. Revenue after line discounts and net of returns. Gross profit = revenue − cost snapshot at time of sale, for the pieces the customer kept.',
    byChannel: totalsRow, byProduct: byProduct.map((r) => (showCost ? { ...r, grossProfit: r.revenue - r.cost } : { ...r, cost: undefined })),
  };
}

module.exports = { summary, salesSeries, trending, salesReport };
