const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const { runInTransaction } = require('../../utils/transaction');
const { paginate, pageMeta } = require('../../utils/pagination');
const { hasAllLocations } = require('../../middleware/scope');
const { nextNumber } = require('../shared/counter.model');
const Dispatch = require('./dispatch.model');
const Sale = require('../sales/sale.model');
const Retailer = require('../parties/retailer.model');
const Location = require('../inventory/location.model');
const audit = require('../audit/audit.service');
const { planRoute } = require('./geo');

// Which status can follow which. Packing can be skipped (load and go), delivery cannot.
const NEXT = {
  confirmed: ['packed', 'dispatched', 'returned'],
  packed: ['dispatched', 'returned'],
  dispatched: ['delivered', 'returned'],
  delivered: ['returned'],
  returned: [],
};
const ACTIVE = ['confirmed', 'packed', 'dispatched'];
const STAMP = { packed: 'packedAt', dispatched: 'dispatchedAt', delivered: 'deliveredAt', returned: 'returnedAt' };

const actor = (user) => ({ byId: user?._id || user?.id, byName: user?.name || 'System' });

/** Creates the delivery record for a new retailer order, inside the order's transaction. */
async function createForOrder(session, { sale, retailer, location, user, at = new Date() }) {
  const number = await nextNumber('dispatch', session);
  const route = planRoute(location.city, retailer.city);
  const [doc] = await Dispatch.create([{
    number, saleId: sale._id, saleNumber: sale.number, retailerId: retailer._id, retailerName: retailer.name,
    originLocationId: location._id, originName: location.name, itemCount: sale.itemCount, status: 'confirmed', route,
    history: [{ status: 'confirmed', at, ...actor(user), note: 'Order placed' }], createdBy: user?._id,
  }], { session });
  return doc;
}

/** Older orders placed before dispatch records existed get one the first time staff touch them. */
async function ensureForSale(session, saleId, user) {
  const existing = await Dispatch.findOne({ saleId }).session(session);
  if (existing) return existing;
  const sale = await Sale.findById(saleId).session(session).lean();
  if (!sale || sale.channel !== 'retailer') throw ApiError.notFound('Order');
  const [retailer, location] = await Promise.all([Retailer.findById(sale.retailerId).session(session).lean(), Location.findById(sale.locationId).session(session).lean()]);
  const doc = await createForOrder(session, { sale, retailer, location, user, at: sale.createdAt });
  const carried = sale.dispatchStatus;
  if (['packed', 'dispatched', 'delivered'].includes(carried)) {
    // The old status had no times or crew, so record what we know and mark the rest as not recorded.
    const now = new Date();
    doc.packedAt = now;
    if (carried !== 'packed') {
      doc.set({ driver: { name: 'Not recorded' }, vehicle: { plate: 'N/A' }, dispatchedAt: carried === 'delivered' ? sale.createdAt : now });
      doc.eta = new Date(doc.dispatchedAt.getTime() + doc.route.durationMin * 60000);
    }
    if (carried === 'delivered') doc.deliveredAt = now;
    doc.status = carried;
    doc.history.push({ status: carried, at: now, ...actor(user), note: 'Carried over from the order' });
    await doc.save({ session });
  }
  return doc;
}

/** Where the truck is along the lane, 0 to 1. Simulated from the dispatch time and ETA (there is no GPS). */
function progressOf(d, now = Date.now()) {
  if (d.status === 'delivered') return 1;
  if (d.status !== 'dispatched' || !d.dispatchedAt || !d.eta) return 0;
  const span = new Date(d.eta) - new Date(d.dispatchedAt);
  if (span <= 0) return 0.98;
  return Math.max(0, Math.min(0.98, (now - new Date(d.dispatchedAt)) / span));
}

function view(d, now = Date.now()) {
  const late = d.status === 'dispatched' && d.eta && now > new Date(d.eta);
  return { ...d, progress: Math.round(progressOf(d, now) * 1000) / 1000, late: Boolean(late), active: ACTIVE.includes(d.status) };
}

function scopeFilter(user) {
  if (user.dataScope === 'own_retailer') return { retailerId: new mongoose.Types.ObjectId(String(user.retailerId)) };
  if (!hasAllLocations(user)) return { originLocationId: { $in: user.locationIds.map((id) => new mongoose.Types.ObjectId(id)) } };
  return {};
}

async function list(user, query = {}) {
  const { page, limit, skip } = paginate(query, { defaultLimit: 50, maxLimit: 200 });
  const filter = { ...scopeFilter(user) };
  if (query.status) filter.status = { $in: String(query.status).split(',').filter((s) => NEXT[s]) };
  if (query.active === '1' || query.active === 'true') filter.status = { $in: ACTIVE };
  if (query.retailerId && mongoose.isValidObjectId(query.retailerId)) {
    if (filter.retailerId && String(filter.retailerId) !== String(query.retailerId)) throw ApiError.forbidden('You can only see your own deliveries.');
    filter.retailerId = new mongoose.Types.ObjectId(String(query.retailerId));
  }
  if (query.saleId && mongoose.isValidObjectId(query.saleId)) filter.saleId = query.saleId;
  const [rows, total] = await Promise.all([
    Dispatch.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Dispatch.countDocuments(filter),
  ]);
  const now = Date.now();
  return { items: rows.map((d) => view(d, now)), meta: pageMeta(page, limit, total) };
}

async function detail(user, id) {
  if (!mongoose.isValidObjectId(id)) throw ApiError.notFound('Dispatch');
  const d = await Dispatch.findOne({ _id: id, ...scopeFilter(user) }).lean();
  if (!d) throw ApiError.notFound('Dispatch');
  return view(d);
}

/** Per-retailer lane summary for the map: deliveries made, typical time on the road, on-time rate. */
async function lanes(user) {
  const rows = await Dispatch.aggregate([
    { $match: scopeFilter(user) },
    { $sort: { createdAt: -1 } },
    { $group: {
      _id: '$retailerId', retailerName: { $first: '$retailerName' }, route: { $first: '$route' }, originName: { $first: '$originName' },
      total: { $sum: 1 },
      delivered: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } },
      active: { $sum: { $cond: [{ $in: ['$status', ACTIVE] }, 1, 0] } },
      onTime: { $sum: { $cond: [{ $eq: ['$onTime', true] }, 1, 0] } },
      avgDeliveryMinutes: { $avg: '$deliveryMinutes' },
      lastDeliveredAt: { $max: '$deliveredAt' },
    } },
    { $sort: { retailerName: 1 } },
  ]);
  return rows.map(({ _id, ...r }) => ({
    retailerId: _id, ...r,
    avgDeliveryMinutes: r.avgDeliveryMinutes == null ? null : Math.round(r.avgDeliveryMinutes),
    onTimeRate: r.delivered ? Math.round((r.onTime / r.delivered) * 100) / 100 : null,
  }));
}

/** Apply one status change: stamps the time, sets the ETA when the truck leaves, keeps the order in step. */
async function applyStatus(session, d, status, user, { note, eta, at = new Date() } = {}) {
  if (d.status === status) return d;
  if (!NEXT[d.status].includes(status)) throw ApiError.conflict('BAD_TRANSITION', `A ${d.status} delivery cannot be marked ${status}.`);
  const before = d.status;
  if (status === 'dispatched') {
    if (!d.driver?.name || !d.vehicle?.plate) throw ApiError.badRequest('DRIVER_REQUIRED', 'Assign a driver and a vehicle before the truck leaves.');
    if (!d.packedAt) d.packedAt = at;
    d.eta = eta ? new Date(eta) : new Date(at.getTime() + (d.route?.durationMin || 180) * 60000);
    if (d.eta <= at) throw ApiError.badRequest('BAD_ETA', 'The ETA must be after the dispatch time.');
  }
  if (status === 'delivered') {
    d.deliveryMinutes = Math.round((at - d.dispatchedAt) / 60000);
    d.onTime = at <= d.eta;
  }
  d[STAMP[status]] = at;
  d.status = status;
  d.history.push({ status, at, ...actor(user), note });
  await d.save({ session });
  await Sale.updateOne({ _id: d.saleId }, { $set: { dispatchStatus: status } }, { session });
  await audit.record(user, { action: 'dispatch.status', entity: 'dispatches', recordId: d._id, recordRef: `${d.number} · ${d.saleNumber}`, summary: note, before: { status: before }, after: { status } }, session);
  return d;
}

async function loadForWrite(session, user, id) {
  if (!mongoose.isValidObjectId(id)) throw ApiError.notFound('Dispatch');
  const d = await Dispatch.findOne({ _id: id, ...scopeFilter(user) }).session(session);
  if (!d) throw ApiError.notFound('Dispatch');
  return d;
}

async function assertOrderOpen(session, d) {
  const sale = await Sale.findById(d.saleId).session(session).lean();
  if (!sale || sale.status !== 'completed') throw ApiError.conflict('ORDER_CANCELLED', 'This order was cancelled, so its delivery is closed.');
}

async function setStatus(user, id, { status, note, eta }) {
  const d = await runInTransaction(async (session) => {
    const doc = await loadForWrite(session, user, id);
    await assertOrderOpen(session, doc);
    return applyStatus(session, doc, status, user, { note, eta });
  });
  return view(d.toObject());
}

/** Same as setStatus, addressed by order (the older /sales/:id/dispatch endpoint). */
async function setStatusForSale(user, saleId, status, note) {
  const d = await runInTransaction(async (session) => {
    const doc = await ensureForSale(session, saleId, user);
    await assertOrderOpen(session, doc);
    return applyStatus(session, doc, status, user, { note });
  });
  return view(d.toObject());
}

async function assign(user, id, { driver, vehicle, note }) {
  const d = await runInTransaction(async (session) => {
    const doc = await loadForWrite(session, user, id);
    if (!['confirmed', 'packed', 'dispatched'].includes(doc.status)) throw ApiError.conflict('DISPATCH_CLOSED', `This delivery is already ${doc.status}.`);
    const before = { driver: doc.driver?.name, vehicle: doc.vehicle?.plate };
    const cur = doc.toObject();
    if (driver) doc.set('driver', { ...(cur.driver || {}), ...driver });
    if (vehicle) doc.set('vehicle', { ...(cur.vehicle || {}), ...vehicle });
    if (note !== undefined) doc.note = note;
    await doc.save({ session });
    await audit.record(user, { action: 'dispatch.assign', entity: 'dispatches', recordId: doc._id, recordRef: `${doc.number} · ${doc.saleNumber}`, before, after: { driver: doc.driver?.name, vehicle: doc.vehicle?.plate } }, session);
    return doc;
  });
  return view(d.toObject());
}

/** Called when an order is cancelled: an open or delivered run is closed as returned. */
async function onOrderCancelled(session, saleId, user, reason) {
  const d = await Dispatch.findOne({ saleId }).session(session);
  if (!d || d.status === 'returned') return;
  await applyStatus(session, d, 'returned', user, { note: reason ? `Order cancelled: ${reason}` : 'Order cancelled' });
}

/** The retailer's own deliveries, newest first (for the self-service account page). */
async function historyForRetailer(retailerId, limit = 50) {
  const rows = await Dispatch.find({ retailerId }).sort({ createdAt: -1 }).limit(limit).lean();
  const now = Date.now();
  return rows.map((d) => {
    const v = view(d, now);
    return { _id: v._id, number: v.number, saleId: v.saleId, saleNumber: v.saleNumber, status: v.status, itemCount: v.itemCount,
      driver: v.driver?.name ? { name: v.driver.name } : undefined, vehicle: v.vehicle, route: v.route, dispatchedAt: v.dispatchedAt, eta: v.eta,
      deliveredAt: v.deliveredAt, deliveryMinutes: v.deliveryMinutes, onTime: v.onTime, progress: v.progress, late: v.late, active: v.active,
      history: v.history.map((h) => ({ status: h.status, at: h.at, note: h.note })) };
  });
}

module.exports = { createForOrder, ensureForSale, setStatus, setStatusForSale, assign, onOrderCancelled, list, detail, lanes, historyForRetailer, progressOf, NEXT };
