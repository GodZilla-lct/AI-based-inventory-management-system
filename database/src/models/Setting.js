'use strict';
const { Schema, model } = require('mongoose');
const { auditFields, cleanJSON } = require('./plugins/common');

/**
 * settings: small key/value configuration editable by Admin. Examples:
 *   currency=PKR, taxRatePct=0, lowStockScanCron="0 * * * *", maxDiscountPctWithoutManager=10,
 *   creditWarnPct=80, receiptFooter="...", trendMinUnits=10, reconcileAutoFix=false
 */
const SettingSchema = new Schema({
  key: { type: String, required: true, match: /^[a-zA-Z][a-zA-Z0-9_.]{1,60}$/ },
  value: { type: Schema.Types.Mixed, required: true },
  description: String,
}, { collection: 'settings' });

auditFields(SettingSchema);
cleanJSON(SettingSchema);
SettingSchema.index({ key: 1 }, { unique: true });

module.exports = model('Setting', SettingSchema);
