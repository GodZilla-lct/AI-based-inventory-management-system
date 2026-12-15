'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, auditFields, cleanJSON } = require('./plugins/common');
const { LOCATION_TYPES, RECORD_STATUS } = require('../config/enums');

/** locations: the warehouse and the brand's own shops. Stock is held per variant per location. */
const LocationSchema = new Schema({
  code: { type: String, required: true, uppercase: true, trim: true, match: /^[A-Z0-9-]{2,12}$/ }, // WH, GLB, GRT
  name: { type: String, required: true, trim: true, maxlength: 80 },
  type: { type: String, enum: LOCATION_TYPES, required: true },
  address: {
    line1: { type: String, trim: true },
    city: { type: String, trim: true, required: true },
    province: { type: String, trim: true },
  },
  phone: String,
  managerId: { type: ObjectId, ref: 'User', default: null },
  status: { type: String, enum: RECORD_STATUS, default: 'active' },
}, { collection: 'locations' });

auditFields(LocationSchema);
cleanJSON(LocationSchema);
LocationSchema.index({ code: 1 }, { unique: true });
LocationSchema.index({ type: 1, status: 1 });

module.exports = model('Location', LocationSchema);
