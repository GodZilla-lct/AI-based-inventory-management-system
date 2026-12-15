const mongoose = require('mongoose');

const retailerSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  contactName: String,
  phone: String,
  email: { type: String, lowercase: true, trim: true },
  city: String,
  address: String,
  creditTermsDays: { type: Number, default: 30, min: 0 },
  creditLimit: { type: Number, default: 0, min: 0 }, // paisa
  balance: { type: Number, default: 0 }, // paisa owed to the brand (sum of balanceDue on open orders)
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // optional login (retailer role)
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, { timestamps: true });
retailerSchema.index({ name: 1 });

module.exports = mongoose.model('Retailer', retailerSchema, 'retailers');
