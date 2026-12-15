'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, cleanJSON } = require('./plugins/common');
const { REPORT_TYPES } = require('../config/enums');

/**
 * report_runs (Phase 2): record of every generated report, its filters, and the moment the
 * data was read ("data as of"), so a printed report can be reproduced and checked (NFR-13).
 * Results are small summaries; large exports would go to file storage later.
 */
const ReportRunSchema = new Schema({
  type: { type: String, enum: REPORT_TYPES, required: true },
  params: {
    from: Date, to: Date,
    locationIds: [ObjectId], retailerId: ObjectId, productId: ObjectId, channel: String,
  },
  basis: String, // "gross profit = revenue - unit cost snapshot; excludes expenses"
  dataAsOf: { type: Date, required: true },
  status: { type: String, enum: ['running', 'ready', 'failed'], default: 'running' },
  rowCount: Number,
  summary: Schema.Types.Mixed,
  requestedBy: { type: ObjectId, ref: 'User', required: true },
  expiresAt: { type: Date, default: () => new Date(Date.now() + 30 * 864e5) },
}, { collection: 'report_runs', timestamps: true });

cleanJSON(ReportRunSchema);
ReportRunSchema.index({ requestedBy: 1, createdAt: -1 });
ReportRunSchema.index({ type: 1, createdAt: -1 });
ReportRunSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = model('ReportRun', ReportRunSchema);
