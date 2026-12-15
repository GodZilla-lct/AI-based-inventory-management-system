'use strict';
const { StockLevel, StockMovement, Sale, Retailer, JobRun, Setting } = require('../models');
const { AppError } = require('./errors');

/**
 * Nightly check that cached numbers still match the ledgers they summarise:
 *   stock_levels.quantity  == SUM(stock_movements.quantity)          per (variant, location)
 *   retailers.balance      == SUM(sales.balanceDue) over open orders  per retailer
 * Mismatches are recorded in job_runs and (if settings.reconcileAutoFix) the cache is reset to the ledger.
 * The ledger is the source of truth; the cache is never the other way round.
 */
async function reconcile({ now = new Date() } = {}) {
  const runKey = `stock_reconcile:${now.toISOString().slice(0, 10)}`;
  let run;
  try {
    run = await JobRun.create({ type: 'stock_reconcile', runKey, dataAsOf: now });
  } catch (e) {
    if (e.code === 11000) throw new AppError('JOB_ALREADY_RAN', `${runKey} already ran`, 409);
    throw e;
  }
  let levels;
  const autoFix = !!(await Setting.findOne({ key: 'reconcileAutoFix' }).lean())?.value;
  const mismatches = [];

  // snapshot session: every read below sees the database at the same instant, so sales made while the
  // job runs cannot show up as false mismatches.
  const session = await StockMovement.db.startSession({ snapshot: true });
  try {
  const ledger = await StockMovement.aggregate([
    { $group: { _id: { v: '$variantId', l: '$locationId' }, qty: { $sum: '$quantity' } } },
  ]).session(session);
  const ledgerMap = new Map(ledger.map((r) => [`${r._id.v}:${r._id.l}`, r.qty]));
  levels = await StockLevel.find({}).select('variantId locationId quantity').session(session).lean();
  for (const lv of levels) {
    const key = `${lv.variantId}:${lv.locationId}`;
    const computed = ledgerMap.get(key) ?? 0;
    ledgerMap.delete(key);
    if (computed !== lv.quantity) mismatches.push({ kind: 'stock_level', refs: { variantId: lv.variantId, locationId: lv.locationId }, cached: lv.quantity, computed });
  }
  for (const [key, computed] of ledgerMap) {
    const [variantId, locationId] = key.split(':');
    mismatches.push({ kind: 'stock_level', refs: { variantId, locationId }, cached: null, computed });
  }

  const owed = await Sale.aggregate([
    { $match: { channel: 'retailer', status: { $in: ['confirmed', 'completed'] } } },
    { $group: { _id: '$retailerId', due: { $sum: '$balanceDue' } } },
  ]).session(session);
  const owedMap = new Map(owed.map((r) => [String(r._id), r.due]));
  for (const r of await Retailer.find({}).select('balance').session(session).lean()) {
    const computed = owedMap.get(String(r._id)) ?? 0;
    if (computed !== r.balance) mismatches.push({ kind: 'retailer_balance', refs: { retailerId: r._id }, cached: r.balance, computed });
  }

  } finally {
    await session.endSession();
  }

  if (autoFix) {
    for (const m of mismatches) {
      if (m.kind === 'stock_level' && m.cached !== null) { await StockLevel.updateOne({ variantId: m.refs.variantId, locationId: m.refs.locationId }, { $set: { quantity: m.computed } }); m.fixed = true; }
      if (m.kind === 'retailer_balance') { await Retailer.updateOne({ _id: m.refs.retailerId }, { $set: { balance: m.computed } }); m.fixed = true; }
    }
  }
  run.set({ status: mismatches.length ? 'partial' : 'succeeded', finishedAt: new Date(), durationMs: Date.now() - run.startedAt, mismatches,
    stats: { checked: levels.length, mismatched: mismatches.length, fixed: mismatches.filter((m) => m.fixed).length } });
  await run.save();
  return run;
}

module.exports = { reconcile };
