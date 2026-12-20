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
async function checkLowStock(pairs) {
  for (const { variantId, locationId } of pairs) {
    try {
      const [level, variant, location] = await Promise.all([
        StockLevel.findOne({ variantId, locationId }).lean(),
        Variant.findById(variantId).lean(),
        Location.findById(locationId).lean(),
      ]);
      if (!variant || !location) continue;
      const qty = level?.quantity ?? 0;
      const key = `stock:${variantId}:${locationId}`;
      if (qty >= variant.minStock) {
        await Notification.updateMany({ dedupeKey: key, resolvedAt: null }, { $set: { resolvedAt: new Date() } });
        continue;
      }
      const product = await Product.findById(variant.productId).lean();
      const label = `${product?.name || variant.sku} · ${variant.size} / ${variant.color}`;
      const out = qty === 0;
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
}

module.exports = { listFor, markRead, markAllRead, create, checkLowStock };
