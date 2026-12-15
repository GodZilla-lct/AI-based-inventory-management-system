'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, cleanJSON } = require('./plugins/common');

/**
 * trend_cache: output of the nightly trend job (FastAPI computes, Node stores).
 * growthPct = (recentUnits - previousUnits) / previousUnits * 100, null when previousUnits = 0.
 * Items under the minimum volume are stored with eligible=false and not ranked.
 * Always shown as an estimate, with generatedAt as "data as of".
 */
const TrendCacheSchema = new Schema({
  scope: { type: String, enum: ['product', 'variant'], required: true },
  refId: { type: ObjectId, required: true }, // productId or variantId
  productId: { type: ObjectId, ref: 'Product', required: true },
  label: String, // "Lawn Kurta, Printed · M / Indigo"
  locationId: { type: ObjectId, ref: 'Location', default: null }, // null = all locations
  channel: { type: String, enum: ['all', 'shop', 'retailer'], default: 'all' },
  periodEnd: { type: Date, required: true },
  windowDays: { type: Number, default: 30 },
  recentUnits: { type: Number, min: 0, required: true },
  previousUnits: { type: Number, min: 0, required: true },
  growthPct: { type: Number, default: null },
  eligible: { type: Boolean, default: true },
  rank: { type: Number, default: null },
  runId: { type: ObjectId, ref: 'JobRun' },
  generatedAt: { type: Date, default: Date.now },
}, { collection: 'trend_cache', versionKey: false });

cleanJSON(TrendCacheSchema);
TrendCacheSchema.index({ scope: 1, refId: 1, locationId: 1, channel: 1, periodEnd: 1 }, { unique: true });
TrendCacheSchema.index({ periodEnd: -1, scope: 1, eligible: 1, rank: 1 });
TrendCacheSchema.index({ generatedAt: 1 }, { expireAfterSeconds: 120 * 86400 });

module.exports = model('TrendCache', TrendCacheSchema);
