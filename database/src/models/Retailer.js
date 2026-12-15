'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, money, auditFields, cleanJSON } = require('./plugins/common');
const { RETAILER_STATUS } = require('../config/enums');

/**
 * retailers: business customers who buy in bulk on credit terms.
 * `balance` = sum of balanceDue on their open orders. It is a cached number, changed only in the
 * same transaction as the order/payment/return that moves it, and rechecked by the nightly job.
 */
const RetailerSchema = new Schema({
  code: { type: String, required: true, uppercase: true, match: /^RT-[0-9]{3,6}$/ }, // RT-0042
  businessName: { type: String, required: true, trim: true, maxlength: 120 },
  contactPerson: { type: String, trim: true, maxlength: 80 },
  phone: { type: String, required: true, match: /^\+?[0-9\- ]{7,20}$/ },
  email: { type: String, lowercase: true, trim: true },
  address: {
    line1: String,
    city: { type: String, required: true },
    province: String,
  },
  ntn: { type: String, trim: true }, // National Tax Number, optional
  creditLimit: money({ default: 0 }),
  creditTermsDays: { type: Number, min: 0, max: 180, default: 30 },
  balance: money({ default: 0 }),            // outstanding amount owed, paisa
  storeCredit: money({ default: 0 }),        // from returns refunded as credit
  priceTier: { type: String, enum: ['wholesale', 'special'], default: 'wholesale' },
  discountPct: { type: Number, min: 0, max: 50, default: 0 },
  status: { type: String, enum: RETAILER_STATUS, default: 'active' },
  holdReason: String,
  userId: { type: ObjectId, ref: 'User', default: null }, // optional portal login
  lastOrderAt: Date,
  lastPaymentAt: Date,
}, { collection: 'retailers' });

auditFields(RetailerSchema);
cleanJSON(RetailerSchema);
RetailerSchema.virtual('creditAvailable').get(function avail() { return Math.max(0, this.creditLimit - this.balance); });

RetailerSchema.index({ code: 1 }, { unique: true });
RetailerSchema.index({ phone: 1 }, { unique: true });
RetailerSchema.index({ status: 1, businessName: 1 });
RetailerSchema.index({ 'address.city': 1 });
RetailerSchema.index({ businessName: 'text', contactPerson: 'text' }, { name: 'retailer_search' });

module.exports = model('Retailer', RetailerSchema);
