'use strict';
const { Notification, User } = require('../models');

/**
 * Fans a low-stock alert out to admins, inventory managers, and shop managers of that location.
 * dedupeKey = low_stock:<variant>:<location>:<day> -> at most one alert per person per item per day.
 * Called AFTER the sale transaction commits; push (FCM) is sent by a separate worker reading push.status.
 */
async function notifyLowStock(items) {
  const day = new Date().toISOString().slice(0, 10);
  const docs = [];
  for (const { variant, locationId, quantity } of items) {
    const users = await User.find({ status: 'active', $or: [
      { roleKey: { $in: ['admin', 'inventory_manager'] } },
      { roleKey: 'shop_manager', locationIds: locationId },
    ] }).select('_id').lean();
    const type = quantity === 0 ? 'out_of_stock' : 'low_stock';
    for (const u of users) {
      docs.push({
        userId: u._id, type, severity: quantity === 0 ? 'critical' : 'warning', locationId,
        title: `${quantity === 0 ? 'Out of stock' : 'Low stock'}: ${variant.productName} · ${variant.size} / ${variant.color.name}`,
        body: `${quantity} left (minimum ${variant.minStock}). SKU ${variant.sku}.`,
        entity: { kind: 'variant', id: variant._id, number: variant.sku },
        dedupeKey: `${type}:${variant._id}:${locationId}:${day}`,
      });
    }
  }
  if (!docs.length) return 0;
  try {
    const r = await Notification.insertMany(docs, { ordered: false });
    return r.length;
  } catch (err) {
    if (err.code === 11000 || (err.writeErrors && err.writeErrors.every((e) => e.code === 11000))) return err.insertedDocs ? err.insertedDocs.length : 0;
    throw err;
  }
}

module.exports = { notifyLowStock };
