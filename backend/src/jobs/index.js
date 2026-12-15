const cron = require('node-cron');
const logger = require('../utils/logger');
const StockLevel = require('../modules/inventory/stockLevel.model');
const notifications = require('../modules/notifications/notification.service');

// Scheduled low-stock scan (hourly). The per-sale check covers the normal case; this catches anything missed
// (e.g. min stock raised on a variant).
async function lowStockScan() {
  const lows = await StockLevel.aggregate([
    { $lookup: { from: 'variants', localField: 'variantId', foreignField: '_id', as: 'v' } }, { $unwind: '$v' },
    { $match: { 'v.status': 'active', $expr: { $lt: ['$quantity', '$v.minStock'] } } },
    { $project: { variantId: 1, locationId: 1 } },
  ]);
  await notifications.checkLowStock(lows);
  logger.info('low-stock scan done', { flagged: lows.length });
  return lows.length;
}

function startJobs() {
  cron.schedule('5 * * * *', () => lowStockScan().catch((e) => logger.error('low-stock scan failed', { err: e.message })));
  // Nightly trends job (02:00) will call the FastAPI service in Phase 2; until then trends are computed live.
}

module.exports = { startJobs, lowStockScan };
