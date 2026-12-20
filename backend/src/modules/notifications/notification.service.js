const Notification = require('./notification.model');
const StockLevel = require('../inventory/stockLevel.model');
const Variant = require('../catalog/variant.model');
const Product = require('../catalog/product.model');
const Location = require('../inventory/location.model');
const logger = require('../../utils/logger');

function visibleFilter(user) {
  const or = [{ userId: user._id }, { roleKeys: user.roleKey, locationId: null }];
  if (user.dataScope === 'all') or.push({ roleKeys: user.roleKey });
  else if (user.locationIds.length) or.push({ roleKeys: user.roleKey, locationId: { $in: user.locationIds } });
  return { $or: or, resolvedAt: null };
}

async function listFor(user, { unreadOnly } = {}) {
  const filter = visibleFilter(user);
  if (unreadOnly) filter.readBy = { $ne: user._id };
  const items = await Notification.find(filter).sort({ createdAt: -1 }).limit(50).lean();
  const unread = await Notification.countDocuments({ ...visibleFilter(user), readBy: { $ne: user._id } });
  return { items: items.map((n) => ({ ...n, read: (n.readBy || []).some((id) => String(id) === user.id), readBy: undefined })), unread };
}

async function markRead(user, id) {
  await Notification.updateOne({ _id: id, ...visibleFilter(user) }, { $addToSet: { readBy: user._id } });
}
async function markAllRead(user) {
  await Notification.updateMany(visibleFilter(user), { $addToSet: { readBy: user._id } });
}

async function create(doc) {
  if (doc.dedupeKey) {
    // One open alert per key: refresh it instead of piling up duplicates. The hourly scan refreshes every open
    // alert, so it must not clear readBy, or alerts people already read come back as unread every hour.
    // Only a change of type (low stock -> out of stock) or severity makes it unread again.
    const open = { dedupeKey: doc.dedupeKey, resolvedAt: null };
    const severity = doc.severity || 'info';
    const { readBy: _ignored, ...rest } = doc;
    const fields = { ...rest, severity };
    const escalated = await Notification.findOneAndUpdate(
      { ...open, $or: [{ type: { $ne: doc.type } }, { severity: { $ne: severity } }] },
      { $set: { ...fields, readBy: [] } },
      { returnDocument: 'after' },
    );
    if (escalated) return escalated;
    return Notification.findOneAndUpdate(open, { $set: fields, $setOnInsert: { readBy: [] } }, { upsert: true, returnDocument: 'after' });
  }
  return Notification.create(doc);
}

// Called after every stock-out commit and by the scheduled scan. Creates or resolves low-stock alerts.
// Loads every level, variant, product and location it needs in four queries in total (not four per pair),
// because the hourly scan can pass hundreds of pairs.
const ids = (list) => [...new Set(list.map(String))];
const byId = (docs) => new Map(docs.map((d) => [String(d._id), d]));
async function checkLowStock(pairs) {
  if (!pairs?.length) return;
  let levels; let variants; let locations; let products;
  try {
    const variantIds = ids(pairs.map((p) => p.variantId));
    const locationIds = ids(pairs.map((p) => p.locationId));
    [levels, variants, locations] = await Promise.all([
      StockLevel.find({ variantId: { $in: variantIds }, locationId: { $in: locationIds } }).select('variantId locationId quantity').lean(),
      Variant.find({ _id: { $in: variantIds } }).select('productId sku size color minStock').lean().then(byId),
      Location.find({ _id: { $in: locationIds } }).select('name').lean().then(byId),
    ]);
    products = byId(await Product.find({ _id: { $in: ids([...variants.values()].map((v) => v.productId)) } }).select('name').lean());
  } catch (err) {
    logger.error('low-stock check failed', { err: err.message });
    return;
  }
  const qtyOf = new Map(levels.map((l) => [`${l.variantId}:${l.locationId}`, l.quantity]));
  const resolveKeys = [];
  const seen = new Set();
  for (const { variantId, locationId } of pairs) {
    const key = `stock:${variantId}:${locationId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const variant = variants.get(String(variantId));
    const location = locations.get(String(locationId));
    if (!variant || !location) continue;
    const qty = qtyOf.get(`${variantId}:${locationId}`) ?? 0;
    if (qty >= variant.minStock) { resolveKeys.push(key); continue; }
    const label = `${products.get(String(variant.productId))?.name || variant.sku} · ${variant.size} / ${variant.color}`;
    const out = qty === 0;
    try {
      await create({
        roleKeys: ['admin', 'inventory_manager', 'shop_manager'],
        locationId,
        type: out ? 'out_of_stock' : 'low_stock',
        severity: out ? 'critical' : 'warning',
        title: label,
        message: out ? `Out of stock at ${location.name}` : `${qty} left at ${location.name} (min ${variant.minStock})`,
        link: `/stock?variant=${variantId}`,
        dedupeKey: key,
      });
    } catch (err) {
      logger.error('low-stock check failed', { err: err.message });
    }
  }
  if (resolveKeys.length) {
    await Notification.updateMany({ dedupeKey: { $in: resolveKeys }, resolvedAt: null }, { $set: { resolvedAt: new Date() } })
      .catch((err) => logger.error('low-stock resolve failed', { err: err.message }));
  }
}

module.exports = { listFor, markRead, markAllRead, create, checkLowStock };
