const mongoose = require('mongoose');
const { cached, invalidateOnWrite } = require('../../utils/cache');
const locationSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true, trim: true },
  code: { type: String, required: true, unique: true, uppercase: true },
  type: { type: String, enum: ['warehouse', 'shop'], required: true },
  city: String,
  address: String,
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, { timestamps: true });
invalidateOnWrite(locationSchema, 'locations:');

const Location = mongoose.model('Location', locationSchema, 'locations');
// Active locations, warehouse first. Cached for a minute (there are only a handful and they rarely change).
// Returns a shared array: copy it before changing it.
Location.activeCached = () => cached('locations:active', 60_000, () => Location.find({ status: 'active' }).sort({ type: -1, name: 1 }).lean());
module.exports = Location;
