'use strict';
const { Schema, model } = require('mongoose');
const { ObjectId, auditFields, cleanJSON } = require('./plugins/common');

/** categories: Kurta, Jacket, Hoodie... One optional parent level (e.g. Tops > Polo). */
const CategorySchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  slug: { type: String, required: true, lowercase: true, match: /^[a-z0-9-]+$/ },
  parentId: { type: ObjectId, ref: 'Category', default: null },
  sortOrder: { type: Number, default: 0 },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, { collection: 'categories' });

auditFields(CategorySchema);
cleanJSON(CategorySchema);
CategorySchema.index({ slug: 1 }, { unique: true });
CategorySchema.index({ parentId: 1, sortOrder: 1 });

module.exports = model('Category', CategorySchema);
