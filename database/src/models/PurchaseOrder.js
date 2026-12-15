'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, money, qty, auditFields, cleanJSON } = require('./plugins/common');
const { PO_STATUS } = require('../config/enums');

/**
 * purchase_orders (optional, later): goods ordered from a supplier or production unit.
 * Receiving a PO writes `receive` stock movements at the warehouse (ref.kind = purchase_order).
 */
const PurchaseOrderSchema = new Schema({
  number: { type: String, required: true }, // PO-00007
  supplierId: { type: ObjectId, ref: 'Supplier', required: true },
  locationId: { type: ObjectId, ref: 'Location', required: true },
  lines: [{
    variantId: { type: ObjectId, ref: 'Variant', required: true },
    sku: String,
    quantity: qty(),
    receivedQty: qty({ min: 0, default: 0 }),
    unitCost: money(),
  }],
  total: money(),
  status: { type: String, enum: PO_STATUS, default: 'draft' },
  expectedAt: Date,
  note: String,
}, { collection: 'purchase_orders' });

auditFields(PurchaseOrderSchema);
cleanJSON(PurchaseOrderSchema);
PurchaseOrderSchema.index({ number: 1 }, { unique: true });
PurchaseOrderSchema.index({ supplierId: 1, createdAt: -1 });
PurchaseOrderSchema.index({ status: 1, expectedAt: 1 });

module.exports = model('PurchaseOrder', PurchaseOrderSchema);
