'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, qty, auditFields, cleanJSON } = require('./plugins/common');
const { DISPATCH_STATUS } = require('../config/enums');

/**
 * dispatches (Phase 2): status-based tracking for warehouse -> shop (transfer) and
 * warehouse -> retailer (sale). Stock moves are recorded by the transfer / sale, not here,
 * so dispatch can be added later without touching the ledger.
 */
const DispatchSchema = new Schema({
  number: { type: String, required: true }, // DSP-00042, also the public tracking reference
  source: {
    kind: { type: String, enum: ['sale', 'transfer'], required: true },
    id: { type: ObjectId, required: true },
    number: { type: String, required: true },
  },
  fromLocationId: { type: ObjectId, ref: 'Location', required: true },
  destination: {
    kind: { type: String, enum: ['location', 'retailer'], required: true },
    locationId: { type: ObjectId, ref: 'Location' },
    retailerId: { type: ObjectId, ref: 'Retailer' },
    name: String, phone: String, address: String, city: String,
  },
  lines: [{ _id: false, variantId: { type: ObjectId, ref: 'Variant' }, sku: String, quantity: qty() }],
  courier: { name: String, trackingNo: String, cost: Number },
  status: { type: String, enum: DISPATCH_STATUS, default: 'processing' },
  statusHistory: [{
    _id: false, status: { type: String, enum: DISPATCH_STATUS }, at: { type: Date, default: Date.now },
    by: { type: ObjectId, ref: 'User' }, note: String,
  }],
  expectedAt: Date,
  deliveredAt: Date,
  proofOfDelivery: { receivedBy: String, note: String, imageUrl: String },
}, { collection: 'dispatches' });

auditFields(DispatchSchema);
cleanJSON(DispatchSchema);

DispatchSchema.index({ number: 1 }, { unique: true });
DispatchSchema.index({ 'source.kind': 1, 'source.id': 1 }, { unique: true, partialFilterExpression: { status: { $in: ['processing', 'packed', 'dispatched', 'in_transit', 'delivered', 'delayed', 'returned'] } } });
DispatchSchema.index({ status: 1, createdAt: -1 });
DispatchSchema.index({ 'destination.retailerId': 1, createdAt: -1 });
DispatchSchema.index({ 'courier.trackingNo': 1 }, { sparse: true });

module.exports = model('Dispatch', DispatchSchema);
