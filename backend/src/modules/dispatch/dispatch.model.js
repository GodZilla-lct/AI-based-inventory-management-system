const mongoose = require('mongoose');

const STATUSES = ['confirmed', 'packed', 'dispatched', 'delivered', 'returned'];

const placeSchema = new mongoose.Schema({ city: String, lon: Number, lat: Number }, { _id: false });
const historySchema = new mongoose.Schema({
  status: { type: String, enum: STATUSES, required: true },
  at: { type: Date, required: true },
  byId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: String,
  note: String,
}, { _id: false });

// One delivery run per retailer order: who drives it, in what, along which lane, and when each step happened.
const dispatchSchema = new mongoose.Schema({
  number: { type: String, required: true, unique: true },
  saleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', required: true, unique: true },
  saleNumber: String,
  retailerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Retailer', required: true },
  retailerName: String,
  originLocationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', required: true },
  originName: String,
  itemCount: Number,
  status: { type: String, enum: STATUSES, default: 'confirmed', index: true },
  driver: { name: String, phone: String },
  vehicle: { plate: String, type: { type: String } },
  route: { from: placeSchema, to: placeSchema, distanceKm: Number, durationMin: Number },
  packedAt: Date,
  dispatchedAt: Date,
  eta: Date,
  deliveredAt: Date,
  returnedAt: Date,
  deliveryMinutes: Number, // dispatchedAt → deliveredAt
  onTime: Boolean, // delivered by the ETA
  note: String,
  history: [historySchema],
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
dispatchSchema.index({ retailerId: 1, createdAt: -1 });
dispatchSchema.index({ status: 1, eta: 1 });
// Delivery board: newest first, for everyone or for one origin location.
dispatchSchema.index({ createdAt: -1 });
dispatchSchema.index({ originLocationId: 1, createdAt: -1 });

module.exports = mongoose.model('Dispatch', dispatchSchema, 'dispatches');
module.exports.STATUSES = STATUSES;
