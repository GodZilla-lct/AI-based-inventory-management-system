const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const { runInTransaction } = require('../../utils/transaction');
const { paginate, pageMeta, escapeRegex } = require('../../utils/pagination');
const { canSeeCost, canSeeStock, canSeeDrafts, canSeeStockAt, assertLocationAccess, stockLocationIds } = require('../../middleware/scope');
const Product = require('./product.model');
const Variant = require('./variant.model');
const Category = require('./category.model');
const StockLevel = require('../inventory/stockLevel.model');
const Location = require('../inventory/location.model');
const audit = require('../audit/audit.service');

// Colour code for SKUs. One word: its first 3 letters (Black -> BLA). Several words: the first letter of each
// word before the last, then the start of the last word, so "Dark Blue" (DBL) and "Dark Green" (DGR) differ.
const COLOR_CODES = (c) => {
  const words = String(c).split(/[^a-z]+/i).filter(Boolean);
  if (words.length <= 1) return (words[0] || 'X').slice(0, 3).toUpperCase();
  const head = words.slice(0, -1).map((w) => w[0]).join('').slice(0, 2);
  return (head + words[words.length - 1]).slice(0, 3).toUpperCase();
};
const makeSku = (code, size, color) => `${code}-${String(size).toUpperCase().replace(/\s+/g, '')}-${COLOR_CODES(color)}`;

// Gives each generated SKU a free code: if two colours still shorten to the same letters, the later ones get -2, -3...
// `taken` holds SKUs already used (in the database and earlier in the same batch) and is updated in place.
function uniqueSku(taken, base) {
  let sku = base;
  for (let n = 2; taken.has(sku); n += 1) sku = `${base}-${n}`;
  taken.add(sku);
  return sku;
}
async function takenSkus(code, session) {
  const rx = new RegExp(`^${escapeRegex(code)}-`, 'i');
  return new Set(await Variant.find({ sku: rx }).session(session || null).distinct('sku'));
}

const stripCost = (user, v) => (canSeeCost(user) ? v : { ...v, costPrice: undefined, wholesalePrice: user.permissions.has('order:create') || user.permissions.has('account:own') ? v.wholesalePrice : undefined });

async function list(user, query) {
  const { page, limit, skip } = paginate(query, { defaultLimit: 20 });
  const match = {};
  if (query.gender) match.gender = query.gender;
  if (query.status) match.status = query.status; else match.status = { $ne: 'archived' };
  // Roles outside the catalogue and stock teams get launched products only, whatever status they ask for.
  const launchedOnly = !canSeeDrafts(user);
  if (launchedOnly) match.status = 'active';
  const seesStock = canSeeStock(user);
  if (query.season) match.season = query.season;
  if (query.categoryId) match.categoryId = new mongoose.Types.ObjectId(String(query.categoryId));
  if (query.q) {
    const rx = new RegExp(escapeRegex(query.q), 'i');
    const skuHits = await Variant.find({ sku: rx }).distinct('productId');
    match.$or = [{ name: rx }, { code: rx }, { _id: { $in: skuHits } }];
  }
  const [res] = await Product.aggregate([
    { $match: match },
    { $sort: { launchedAt: -1, name: 1 } },
    { $facet: {
      items: [
        { $skip: skip }, { $limit: limit },
        { $lookup: { from: 'variants', localField: '_id', foreignField: 'productId', as: 'variants' } },
        { $lookup: { from: 'stock_levels', localField: '_id', foreignField: 'productId', as: 'levels' } },
        { $lookup: { from: 'categories', localField: 'categoryId', foreignField: '_id', as: 'category' } },
      ],
      count: [{ $count: 'n' }],
    } },
  ]);
  const items = res.items.map((p) => {
    p.levels = p.levels.filter((l) => canSeeStockAt(user, l.locationId));
    const stockByVariant = {};
    for (const l of p.levels) stockByVariant[l.variantId] = (stockByVariant[l.variantId] || 0) + l.quantity;
    const active = p.variants.filter((v) => v.status === 'active');
    const low = active.filter((v) => (stockByVariant[v._id] || 0) > 0 && (stockByVariant[v._id] || 0) < v.minStock).length;
    const out = active.filter((v) => !(stockByVariant[v._id] > 0)).length;
    const prices = active.map((v) => v.sellingPrice);
    const stockFields = seesStock ? { stock: p.levels.reduce((s, l) => s + l.quantity, 0), low, out } : { stock: null, low: null, out: null };
    return {
      _id: p._id, name: p.name, code: p.code, gender: p.gender, season: p.season, status: p.status, imageUrl: p.imageUrl,
      category: p.category[0]?.name, variantCount: active.length,
      priceMin: prices.length ? Math.min(...prices) : 0, priceMax: prices.length ? Math.max(...prices) : 0, ...stockFields,
    };
  });
  const visibleStatus = launchedOnly ? 'active' : { $ne: 'archived' };
  const genderCounts = await Product.aggregate([{ $match: { status: visibleStatus } }, { $group: { _id: '$gender', n: { $sum: 1 } } }]);
  const totalVariants = launchedOnly
    ? await Variant.countDocuments({ status: 'active', productId: { $in: await Product.find({ status: 'active' }).distinct('_id') } })
    : await Variant.countDocuments({ status: 'active' });
  return { items, meta: { ...pageMeta(page, limit, res.count[0]?.n || 0), genderCounts: Object.fromEntries(genderCounts.map((g) => [g._id, g.n])), totalVariants } };
}

async function get(user, id) {
  const p = await Product.findById(id).populate('categoryId', 'name').lean();
  // A draft (or archived) product the role may not see is answered like one that doesn't exist.
  if (!p || (p.status !== 'active' && !canSeeDrafts(user))) throw ApiError.notFound('Product');
  const variants = await Variant.find({ productId: id }).sort({ size: 1, color: 1 }).lean();
  if (!canSeeStock(user)) {
    const vs = variants.filter((v) => v.status === 'active').map((v) => ({ ...stripCost(user, v), minStock: undefined, stock: null, total: null }));
    return { ...p, category: p.categoryId?.name, categoryId: p.categoryId?._id, variants: vs, locations: [], canSeeStock: false, canSeeCost: canSeeCost(user) };
  }
  const levels = (await StockLevel.find({ productId: id }).lean()).filter((l) => canSeeStockAt(user, l.locationId));
  const locations = (await Location.activeCached()).filter((l) => canSeeStockAt(user, l._id)).map(({ _id, name, type }) => ({ _id, name, type }));
  const vs = variants.map((v) => {
    const byLoc = Object.fromEntries(locations.map((l) => [String(l._id), 0]));
    for (const l of levels) if (String(l.variantId) === String(v._id)) byLoc[String(l.locationId)] = l.quantity;
    return { ...stripCost(user, v), stock: byLoc, total: Object.values(byLoc).reduce((a, b) => a + b, 0) };
  });
  return { ...p, category: p.categoryId?.name, categoryId: p.categoryId?._id, variants: vs, locations, canSeeStock: true, canSeeCost: canSeeCost(user) };
}

async function create(user, body) {
  const { variants: variantInput = [], sizes, colors, sellingPrice, wholesalePrice, costPrice, minStock, ...productData } = body;
  // Either explicit variants, or a size × colour grid with shared prices.
  const rows = variantInput.length ? variantInput : (sizes || []).flatMap((size) => (colors || []).map((color) => ({ size, color, sellingPrice, wholesalePrice, costPrice, minStock })));
  if (!rows.length) throw ApiError.badRequest('NO_VARIANTS', 'Add at least one size and one colour.');
  return runInTransaction(async (s) => {
    const [p] = await Product.create([{ ...productData, code: productData.code.toUpperCase(), createdBy: user._id }], { session: s });
    const taken = await takenSkus(p.code, s);
    for (const r of rows) if (r.sku) taken.add(r.sku);
    const docs = rows.map((r) => ({ ...r, productId: p._id, sku: r.sku || uniqueSku(taken, makeSku(p.code, r.size, r.color)) }));
    await Variant.insertMany(docs, { session: s });
    await audit.record(user, { action: 'product.create', entity: 'products', recordId: p._id, recordRef: `${p.name} (${p.code})`, summary: `${docs.length} variants` }, s);
    return p;
  });
}

async function update(user, id, body) {
  return runInTransaction(async (s) => {
    const before = await Product.findById(id).session(s).lean();
    if (!before) throw ApiError.notFound('Product');
    const p = await Product.findByIdAndUpdate(id, { ...body, updatedBy: user._id }, { returnDocument: 'after', runValidators: true, session: s });
    const changed = Object.keys(body).filter((k) => String(before[k]) !== String(body[k]));
    await audit.record(user, { action: 'product.update', entity: 'products', recordId: p._id, recordRef: p.name, summary: changed.join(', '),
      before: Object.fromEntries(changed.map((k) => [k, before[k]])), after: Object.fromEntries(changed.map((k) => [k, body[k]])) }, s);
    return p;
  });
}

async function addVariant(user, productId, body) {
  const p = await Product.findById(productId).lean();
  if (!p) throw ApiError.notFound('Product');
  return runInTransaction(async (s) => {
    const sku = body.sku || uniqueSku(await takenSkus(p.code, s), makeSku(p.code, body.size, body.color));
    const [v] = await Variant.create([{ ...body, productId, sku }], { session: s });
    await audit.record(user, { action: 'variant.create', entity: 'variants', recordId: v._id, recordRef: v.sku }, s);
    return v;
  });
}

async function updateVariant(user, id, body) {
  return runInTransaction(async (s) => {
    const before = await Variant.findById(id).session(s).lean();
    if (!before) throw ApiError.notFound('Variant');
    const v = await Variant.findByIdAndUpdate(id, body, { returnDocument: 'after', runValidators: true, session: s });
    const changed = Object.keys(body).filter((k) => String(before[k]) !== String(body[k]));
    await audit.record(user, { action: 'variant.update', entity: 'variants', recordId: v._id, recordRef: v.sku, summary: changed.join(', '),
      before: Object.fromEntries(changed.map((k) => [k, before[k]])), after: Object.fromEntries(changed.map((k) => [k, body[k]])) }, s);
    return v;
  });
}

/** Compact variant search for sale screens: name/SKU match, with stock at one location. */
async function searchVariants(user, { q, locationId, limit = 20 }) {
  // Stock at a location is for roles with stock:read; shop staff only at their own shops.
  if (locationId && !canSeeStock(user)) throw ApiError.forbidden('Your role cannot see stock levels.');
  if (locationId && stockLocationIds(user)) assertLocationAccess(user, locationId);
  const rx = q ? new RegExp(escapeRegex(q), 'i') : null;
  const productFilter = { status: 'active' };
  if (rx) productFilter.$or = [{ name: rx }, { code: rx }];
  const products = await Product.find(productFilter).select('_id name code').limit(200).lean();
  const variantFilter = { status: 'active', $or: [{ productId: { $in: products.map((p) => p._id) } }, ...(rx ? [{ sku: rx }] : [])] };
  const variants = await Variant.find(variantFilter).limit(Number(limit) * 10).lean();
  const pids = [...new Set(variants.map((v) => String(v.productId)))];
  const prodMap = Object.fromEntries((await Product.find({ _id: { $in: pids } }).select('name code').lean()).map((p) => [String(p._id), p]));
  const levels = locationId ? await StockLevel.find({ locationId, variantId: { $in: variants.map((v) => v._id) } }).lean() : [];
  const qty = Object.fromEntries(levels.map((l) => [String(l.variantId), l.quantity]));
  // Group by product for the size/colour picker.
  const groups = {};
  for (const v of variants) {
    const pid = String(v.productId);
    if (!groups[pid]) groups[pid] = { productId: pid, name: prodMap[pid]?.name, code: prodMap[pid]?.code, variants: [] };
    groups[pid].variants.push({ ...stripCost(user, v), available: qty[String(v._id)] ?? 0 });
  }
  return Object.values(groups).slice(0, Number(limit));
}

module.exports = { makeSku, list, get, create, update, addVariant, updateVariant, searchVariants, categories: () => Category.activeCached() };
