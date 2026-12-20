const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const { runInTransaction } = require('../../utils/transaction');
const { paginate, pageMeta, escapeRegex } = require('../../utils/pagination');
const { assertLocationAccess, hasAllLocations, stockLocationIds, canSeeStockAt } = require('../../middleware/scope');
const { nextNumber } = require('../shared/counter.model');
const StockLevel = require('./stockLevel.model');
const StockMovement = require('./stockMovement.model');
const StockTransfer = require('./stockTransfer.model');
const Location = require('./location.model');
const Variant = require('../catalog/variant.model');
const Product = require('../catalog/product.model');
const Supplier = require('../parties/supplier.model');
const audit = require('../audit/audit.service');
const notifications = require('../notifications/notification.service');

const oid = (v) => new mongoose.Types.ObjectId(String(v));

/**
 * The ONLY way stock changes. Inside the caller's transaction:
 *  - negative delta: conditional update (quantity >= n) so stock can never go below zero
 *  - positive delta: upsert the level
 *  - append one stock_movements row with balanceAfter
 */
async function move(session, { variantId, productId, locationId, delta, type, reason, reference, userId, supplierId }) {
  if (!Number.isInteger(delta) || delta === 0) throw ApiError.badRequest('INVALID_QUANTITY', 'Quantity must be a whole number.');
  if (!productId) {
    const v = await Variant.findById(variantId).session(session).lean();
    if (!v) throw ApiError.notFound('Variant');
    productId = v.productId;
  }
  let level;
  if (delta < 0) {
    level = await StockLevel.findOneAndUpdate(
      { variantId, locationId, quantity: { $gte: -delta } },
      { $inc: { quantity: delta } },
      { returnDocument: 'after', session },
    );
    if (!level) {
      const current = await StockLevel.findOne({ variantId, locationId }).session(session).lean();
      const v = await Variant.findById(variantId).session(session).lean();
      throw ApiError.conflict('INSUFFICIENT_STOCK', `Only ${current?.quantity ?? 0} of ${v?.sku || 'this item'} left at this location.`, {
        variantId: String(variantId), locationId: String(locationId), available: current?.quantity ?? 0, requested: -delta,
      });
    }
  } else {
    level = await StockLevel.findOneAndUpdate(
      { variantId, locationId },
      { $inc: { quantity: delta }, $setOnInsert: { productId } },
      { returnDocument: 'after', upsert: true, session },
    );
  }
  const [movement] = await StockMovement.create([{
    variantId, productId, locationId, type, quantity: delta, balanceAfter: level.quantity, reason, reference, userId, supplierId,
  }], { session });
  return { level, movement };
}

async function labelFor(variantId) {
  const v = await Variant.findById(variantId).lean();
  if (!v) throw ApiError.notFound('Variant');
  const p = await Product.findById(v.productId).lean();
  return { variant: v, product: p, label: `${p?.name} · ${v.size} / ${v.color}` };
}

async function adjust(user, { variantId, locationId, direction, quantity, reason, note }) {
  assertLocationAccess(user, locationId);
  const { variant, label } = await labelFor(variantId);
  const location = await Location.findById(locationId).lean();
  if (!location) throw ApiError.notFound('Location');
  const delta = direction === 'add' ? quantity : -quantity;
  const result = await runInTransaction(async (session) => {
    const r = await move(session, {
      variantId, productId: variant.productId, locationId, delta,
      type: delta > 0 ? 'adjustment_in' : 'adjustment_out',
      reason: note ? `${reason}: ${note}` : reason,
      reference: { kind: 'adjustment' }, userId: user._id,
    });
    await audit.record(user, {
      action: 'stock.adjust', entity: 'stock_levels', recordId: r.level._id,
      recordRef: `${variant.sku} · ${location.name}`,
      summary: `${delta > 0 ? '+' : ''}${delta} · ${reason}`,
      before: { quantity: r.level.quantity - delta }, after: { quantity: r.level.quantity },
    }, session);
    return r;
  });
  notifications.checkLowStock([{ variantId, locationId }]); // raises or resolves the alert
  return { label, balanceAfter: result.level.quantity, movementId: result.movement._id };
}

async function receive(user, { locationId, items, reference, supplierId }) {
  assertLocationAccess(user, locationId);
  const location = await Location.findById(locationId).lean();
  if (!location) throw ApiError.notFound('Location');
  const supplier = supplierId ? await Supplier.findById(supplierId).lean() : null;
  if (supplierId && !supplier) throw ApiError.notFound('Supplier');
  const result = await runInTransaction(async (session) => {
    const out = [];
    for (const it of items) {
      const r = await move(session, {
        variantId: it.variantId, locationId, delta: it.quantity, type: 'receive',
        reason: `Received${supplier ? ` from ${supplier.name}` : ''}${reference ? `: ${reference}` : ''}`, reference: { kind: 'receive', number: reference }, userId: user._id, supplierId: supplier?._id,
      });
      out.push({ variantId: it.variantId, balanceAfter: r.level.quantity });
    }
    await audit.record(user, {
      action: 'stock.receive', entity: 'stock_movements', recordRef: `${location.name}${reference ? ` · ${reference}` : ''}`,
      summary: `${items.reduce((s, i) => s + i.quantity, 0)} units across ${items.length} variants`,
    }, session);
    return out;
  });
  notifications.checkLowStock(items.map((i) => ({ variantId: i.variantId, locationId })));
  return result;
}

/** Stock levels pivoted: one row per variant with a quantity per location. */
async function listLevels(user, query) {
  const { page, limit, skip } = paginate(query, { defaultLimit: 25 });
  const visible = stockLocationIds(user);
  const locations = (await Location.activeCached()).filter((l) => canSeeStockAt(user, l._id));
  if (query.locationId && visible) assertLocationAccess(user, query.locationId); // shop staff: own shop only
  const scopeIds = hasAllLocations(user) ? locations.map((l) => String(l._id)) : user.locationIds;
  const focusIds = query.locationId ? [String(query.locationId)] : scopeIds;
  const activeProducts = await Product.find({ status: 'active' }).distinct('_id');
  const match = { status: 'active', productId: { $in: activeProducts } };
  if (query.productId) match.productId = oid(query.productId);
  if (query.variantId) match._id = oid(query.variantId);

  const pipeline = [
    { $match: match },
    { $lookup: { from: 'products', localField: 'productId', foreignField: '_id', as: 'product' } },
    { $unwind: '$product' },
  ];
  if (query.q) {
    const rx = new RegExp(escapeRegex(query.q), 'i');
    pipeline.push({ $match: { $or: [{ sku: rx }, { 'product.name': rx }, { color: rx }] } });
  }
  pipeline.push(
    { $lookup: { from: 'stock_levels', localField: '_id', foreignField: 'variantId', as: 'levels' } },
    ...(visible ? [{ $addFields: { levels: { $filter: { input: '$levels', as: 'l', cond: { $in: [{ $toString: '$$l.locationId' }, visible] } } } } }] : []),
    { $addFields: {
      focusLevels: { $filter: { input: '$levels', as: 'l', cond: { $in: [{ $toString: '$$l.locationId' }, focusIds] } } },
    } },
    { $addFields: {
      focusMin: { $min: { $map: { input: focusIds, as: 'fid', in: {
        $ifNull: [{ $first: { $map: { input: { $filter: { input: '$focusLevels', as: 'f', cond: { $eq: [{ $toString: '$$f.locationId' }, '$$fid'] } } }, as: 'x', in: '$$x.quantity' } } }, 0],
      } } } },
      total: { $sum: '$levels.quantity' },
    } },
    { $addFields: { state: { $cond: [{ $eq: ['$focusMin', 0] }, 'out', { $cond: [{ $lt: ['$focusMin', '$minStock'] }, 'low', 'ok'] }] } } },
  );
  if (query.status === 'attention') pipeline.push({ $match: { state: { $in: ['out', 'low'] } } });
  else if (query.status) pipeline.push({ $match: { state: query.status } });
  // Out of stock first, then low, then the rest.
  pipeline.push(
    { $addFields: { rank: { $switch: { branches: [{ case: { $eq: ['$state', 'out'] }, then: 0 }, { case: { $eq: ['$state', 'low'] }, then: 1 }], default: 2 } } } },
    { $sort: { rank: 1, 'product.name': 1, sku: 1 } },
  );
  pipeline.push({ $facet: { items: [{ $skip: skip }, { $limit: limit }], count: [{ $count: 'n' }] } });

  const [res] = await Variant.aggregate(pipeline);
  const items = res.items.map((v) => {
    const byLoc = {};
    for (const l of v.levels) byLoc[String(l.locationId)] = l.quantity;
    const quantities = {};
    // Shop staff only get their own shops here (levels and locations are already filtered above).
    for (const l of locations) quantities[String(l._id)] = byLoc[String(l._id)] ?? 0;
    return {
      variantId: v._id, sku: v.sku, size: v.size, color: v.color, minStock: v.minStock,
      productId: v.product._id, productName: v.product.name,
      label: `${v.product.name} · ${v.size} / ${v.color}`,
      quantities, total: v.total, state: v.state, focusMin: v.focusMin,
    };
  });
  const counts = await stateCounts(focusIds);
  return { items, locations, focusLocationIds: focusIds, counts, meta: pageMeta(page, limit, res.count[0]?.n || 0) };
}

async function stateCounts(focusIds) {
  const ids = focusIds.map(oid);
  const activeProducts = await Product.find({ status: 'active' }).distinct('_id');
  const [r] = await Variant.aggregate([
    { $match: { status: 'active', productId: { $in: activeProducts } } },
    { $lookup: { from: 'stock_levels', let: { v: '$_id' }, pipeline: [{ $match: { $expr: { $and: [{ $eq: ['$variantId', '$$v'] }, { $in: ['$locationId', ids] }] } } }], as: 'lv' } },
    { $addFields: { qs: { $map: { input: ids, as: 'i', in: { $ifNull: [{ $first: { $map: { input: { $filter: { input: '$lv', as: 'x', cond: { $eq: ['$$x.locationId', '$$i'] } } }, as: 'y', in: '$$y.quantity' } } }, 0] } } } } },
    { $addFields: { mn: { $min: '$qs' } } },
    { $group: { _id: null, out: { $sum: { $cond: [{ $eq: ['$mn', 0] }, 1, 0] } }, low: { $sum: { $cond: [{ $and: [{ $gt: ['$mn', 0] }, { $lt: ['$mn', '$minStock'] }] }, 1, 0] } }, all: { $sum: 1 } } },
  ]);
  return { out: r?.out || 0, low: r?.low || 0, all: r?.all || 0 };
}

async function variantStock(user, variantId) {
  const locations = (await Location.activeCached()).filter((l) => canSeeStockAt(user, l._id));
  const levels = await StockLevel.find({ variantId }).lean();
  const map = Object.fromEntries(levels.map((l) => [String(l.locationId), l.quantity]));
  return locations.map((l) => ({ locationId: l._id, name: l.name, type: l.type, quantity: map[String(l._id)] ?? 0 }));
}

async function listMovements(user, query) {
  const { page, limit, skip } = paginate(query, { defaultLimit: 25 });
  const filter = {};
  if (query.variantId) filter.variantId = query.variantId;
  if (query.type) filter.type = query.type;
  if (query.locationId) { assertLocationAccess(user, query.locationId); filter.locationId = query.locationId; } else if (!hasAllLocations(user)) filter.locationId = { $in: user.locationIds };
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) filter.createdAt.$gte = new Date(query.from);
    if (query.to) filter.createdAt.$lte = new Date(query.to);
  }
  const [rows, total] = await Promise.all([
    StockMovement.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate('variantId', 'sku size color').populate('productId', 'name').populate('locationId', 'name').populate('userId', 'name').lean(),
    StockMovement.countDocuments(filter),
  ]);
  const items = rows.map((m) => ({
    _id: m._id, type: m.type, quantity: m.quantity, balanceAfter: m.balanceAfter, reason: m.reason, reference: m.reference, createdAt: m.createdAt,
    sku: m.variantId?.sku, label: `${m.productId?.name} · ${m.variantId?.size} / ${m.variantId?.color}`,
    location: m.locationId?.name, locationId: m.locationId?._id, user: m.userId?.name,
  }));
  return { items, meta: pageMeta(page, limit, total) };
}

// ---------- transfers ----------
async function requestTransfer(user, { variantId, fromLocationId, toLocationId, quantity, note, complete }) {
  if (String(fromLocationId) === String(toLocationId)) throw ApiError.badRequest('SAME_LOCATION', 'Pick two different locations.');
  const canApprove = user.permissions.has('transfer:approve');
  if (!canApprove) assertLocationAccess(user, toLocationId); // shop staff request stock INTO their shop
  const { variant, label } = await labelFor(variantId);
  const [from, to] = await Promise.all([Location.findById(fromLocationId).lean(), Location.findById(toLocationId).lean()]);
  if (!from || !to) throw ApiError.notFound('Location');
  const doComplete = Boolean(complete && canApprove);
  const transfer = await runInTransaction(async (session) => {
    const number = await nextNumber('transfer', session);
    const [t] = await StockTransfer.create([{
      number, variantId, productId: variant.productId, fromLocationId, toLocationId, quantity, note,
      status: doComplete ? 'completed' : 'requested', requestedBy: user._id,
      ...(doComplete ? { decidedBy: user._id, decidedAt: new Date() } : {}),
    }], { session });
    if (doComplete) await executeTransfer(session, t, user);
    await audit.record(user, {
      action: doComplete ? 'transfer.complete' : 'transfer.request', entity: 'stock_transfers', recordId: t._id,
      recordRef: `${number} · ${variant.sku}`, summary: `${quantity} from ${from.name} to ${to.name}`,
    }, session);
    return t;
  });
  if (doComplete) notifications.checkLowStock([{ variantId, locationId: fromLocationId }, { variantId, locationId: toLocationId }]);
  else {
    await notifications.create({
      roleKeys: ['admin', 'inventory_manager'], type: 'transfer', severity: 'info',
      title: `Transfer requested: ${label}`, message: `${quantity} from ${from.name} to ${to.name} · ${transfer.number}`, link: '/stock?tab=transfers',
    });
  }
  return transfer;
}

async function executeTransfer(session, t, user) {
  const ref = { kind: 'transfer', id: t._id, number: t.number };
  await move(session, { variantId: t.variantId, productId: t.productId, locationId: t.fromLocationId, delta: -t.quantity, type: 'transfer_out', reference: ref, userId: user._id });
  await move(session, { variantId: t.variantId, productId: t.productId, locationId: t.toLocationId, delta: t.quantity, type: 'transfer_in', reference: ref, userId: user._id });
}

async function decideTransfer(user, id, decision) {
  const t = await runInTransaction(async (session) => {
    const tr = await StockTransfer.findOneAndUpdate(
      { _id: id, status: 'requested' },
      { $set: { status: decision === 'approve' ? 'completed' : 'rejected', decidedBy: user._id, decidedAt: new Date() } },
      { returnDocument: 'after', session },
    );
    if (!tr) throw ApiError.conflict('INVALID_TRANSITION', 'This transfer was already handled.');
    if (decision === 'approve') await executeTransfer(session, tr, user);
    await audit.record(user, { action: `transfer.${decision === 'approve' ? 'complete' : 'reject'}`, entity: 'stock_transfers', recordId: tr._id, recordRef: tr.number }, session);
    return tr;
  });
  if (decision === 'approve') notifications.checkLowStock([{ variantId: t.variantId, locationId: t.fromLocationId }, { variantId: t.variantId, locationId: t.toLocationId }]);
  return t;
}

async function listTransfers(user, query) {
  const { page, limit, skip } = paginate(query, { defaultLimit: 25 });
  const filter = {};
  if (query.status) filter.status = query.status;
  if (!hasAllLocations(user)) filter.$or = [{ toLocationId: { $in: user.locationIds } }, { fromLocationId: { $in: user.locationIds } }];
  const [rows, total] = await Promise.all([
    StockTransfer.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate('variantId', 'sku size color').populate('productId', 'name').populate('fromLocationId', 'name').populate('toLocationId', 'name').populate('requestedBy', 'name').lean(),
    StockTransfer.countDocuments(filter),
  ]);
  const items = rows.map((t) => ({
    _id: t._id, number: t.number, status: t.status, quantity: t.quantity, note: t.note, createdAt: t.createdAt,
    sku: t.variantId?.sku, label: `${t.productId?.name} · ${t.variantId?.size} / ${t.variantId?.color}`,
    from: t.fromLocationId?.name, to: t.toLocationId?.name, requestedBy: t.requestedBy?.name,
  }));
  return { items, meta: pageMeta(page, limit, total) };
}

module.exports = { move, adjust, receive, listLevels, variantStock, listMovements, requestTransfer, decideTransfer, listTransfers };
