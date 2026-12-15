'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, cleanJSON } = require('./plugins/common');
const { JOB_TYPES, JOB_STATUS } = require('../config/enums');

/**
 * job_runs: one row per scheduled job execution (node-cron). The nightly stock_reconcile run
 * recomputes SUM(stock_movements.quantity) per variant+location and compares it to
 * stock_levels.quantity; differences are listed in `mismatches` and an admin notification is sent.
 * The lock index stops two app instances from running the same job at the same time.
 */
const JobRunSchema = new Schema({
  type: { type: String, enum: JOB_TYPES, required: true },
  status: { type: String, enum: JOB_STATUS, default: 'running' },
  runKey: { type: String, required: true }, // e.g. stock_reconcile:2026-12-12 (one per night)
  startedAt: { type: Date, default: Date.now },
  finishedAt: Date,
  durationMs: Number,
  stats: { checked: Number, mismatched: Number, fixed: Number, created: Number },
  mismatches: [{
    _id: false,
    kind: String, // stock_level | retailer_balance | sale_balance
    refs: { variantId: ObjectId, locationId: ObjectId, retailerId: ObjectId, saleId: ObjectId },
    cached: Number,
    computed: Number,
    fixed: { type: Boolean, default: false },
  }],
  dataAsOf: Date, // the cluster time the job read at
  error: String,
}, { collection: 'job_runs', timestamps: true });

cleanJSON(JobRunSchema);
JobRunSchema.index({ runKey: 1 }, { unique: true });
JobRunSchema.index({ type: 1, startedAt: -1 });
JobRunSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 86400 }); // keep 6 months

module.exports = model('JobRun', JobRunSchema);
