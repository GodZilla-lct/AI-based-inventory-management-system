const mongoose = require('mongoose');
const { cached, invalidateOnWrite } = require('../../utils/cache');
const categorySchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true, trim: true },
  gender: { type: String, enum: ['men', 'women', 'kids', 'unisex'], default: 'unisex' },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, { timestamps: true });
invalidateOnWrite(categorySchema, 'categories:');

const Category = mongoose.model('Category', categorySchema, 'categories');
// Active categories by name, cached for five minutes (they change only when the catalogue is restructured).
Category.activeCached = () => cached('categories:active', 5 * 60_000, () => Category.find({ status: 'active' }).sort({ name: 1 }).lean());
module.exports = Category;
