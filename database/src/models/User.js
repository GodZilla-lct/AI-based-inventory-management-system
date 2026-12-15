'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, auditFields, cleanJSON } = require('./plugins/common');
const { USER_STATUS } = require('../config/enums');

const DeviceTokenSchema = new Schema({
  token: { type: String, required: true },
  platform: { type: String, enum: ['android', 'web'], default: 'android' },
  lastSeenAt: { type: Date, default: Date.now },
}, { _id: false });

/** users: staff accounts and (optionally) retailer logins. */
const UserSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, trim: true, lowercase: true, match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  phone: { type: String, trim: true, match: /^\+?[0-9\- ]{7,20}$/ },
  passwordHash: { type: String, required: true, select: false },
  roleId: { type: ObjectId, ref: 'Role', required: true },
  roleKey: { type: String, required: true }, // denormalised copy of roles.key for fast checks and audit
  // ABAC: locations this user works at. Required for assigned_locations roles (checked in service).
  locationIds: { type: [{ type: ObjectId, ref: 'Location' }], default: [] },
  defaultLocationId: { type: ObjectId, ref: 'Location', default: null },
  retailerId: { type: ObjectId, ref: 'Retailer', default: null }, // only for the retailer role
  status: { type: String, enum: USER_STATUS, default: 'active' },
  failedLoginCount: { type: Number, default: 0, min: 0 },
  lockedUntil: { type: Date, default: null },
  lastLoginAt: { type: Date, default: null },
  passwordChangedAt: { type: Date, default: null }, // tokens issued before this are rejected
  deviceTokens: { type: [DeviceTokenSchema], default: [] },
}, { collection: 'users' });

auditFields(UserSchema);
cleanJSON(UserSchema);

UserSchema.path('defaultLocationId').validate(function inList(v) {
  return !v || this.locationIds.some((id) => id.equals(v));
}, 'defaultLocationId must be one of locationIds');
UserSchema.pre('validate', function retailerLink() {
  if (this.roleKey === 'retailer' && !this.retailerId) this.invalidate('retailerId', 'retailer users must be linked to a retailer');
  if (this.roleKey !== 'retailer' && this.retailerId) this.invalidate('retailerId', 'only retailer users can have retailerId');
});

UserSchema.index({ email: 1 }, { unique: true });
UserSchema.index({ roleKey: 1, status: 1 });
UserSchema.index({ locationIds: 1, roleKey: 1 });
UserSchema.index({ retailerId: 1 }, { unique: true, partialFilterExpression: { retailerId: { $type: 'objectId' } } });
UserSchema.index({ 'deviceTokens.token': 1 }, { sparse: true });

module.exports = model('User', UserSchema);
