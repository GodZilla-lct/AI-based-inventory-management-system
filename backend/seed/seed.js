/* eslint-disable no-console */
// Synthetic clothing-brand data: 1 warehouse + 2 shops, ~28 products with size x colour variants,
// one user per role, 14 retailers, ~4 months of shop sales and retailer orders with seasonality
// (winter wear rising towards December), partial payments, signed receipts and a consistent stock ledger.
//
//   npm run seed            (drops and refills the database in MONGO_URI)
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const env = require('../src/config/env');
const { DEFAULT_ROLES } = require('../src/config/permissions');
const { sign } = require('../src/utils/hmac');
const { signedPayload } = require('../src/modules/receipts/receipt.service');
const { FORMATS, Counter } = require('../src/modules/shared/counter.model');

const Role = require('../src/modules/auth/role.model');
const User = require('../src/modules/auth/user.model');
const Category = require('../src/modules/catalog/category.model');
const Product = require('../src/modules/catalog/product.model');
const Variant = require('../src/modules/catalog/variant.model');
const Location = require('../src/modules/inventory/location.model');
const StockLevel = require('../src/modules/inventory/stockLevel.model');
const StockMovement = require('../src/modules/inventory/stockMovement.model');
const StockTransfer = require('../src/modules/inventory/stockTransfer.model');
const Retailer = require('../src/modules/parties/retailer.model');
const Supplier = require('../src/modules/parties/supplier.model');
const Sale = require('../src/modules/sales/sale.model');
const Payment = require('../src/modules/payments/payment.model');
const Receipt = require('../src/modules/receipts/receipt.model');
const AuditLog = require('../src/modules/audit/auditLog.model');
const Notification = require('../src/modules/notifications/notification.model');
const Dispatch = require('../src/modules/dispatch/dispatch.model');
const { planRoute } = require('../src/modules/dispatch/geo');

const DEMO_PASSWORD = 'Password@123';
const DAYS = 120;
const DAY = 864e5;
const PKT = 5 * 3600e3; // Pakistan time = UTC+5

// Deterministic random so every seed gives the same data.
let seed = 42;
const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const ri = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const weighted = (items, w) => { const total = w.reduce((s, x) => s + x, 0); let r = rand() * total; for (let i = 0; i < items.length; i += 1) { r -= w[i]; if (r <= 0) return items[i]; } return items[items.length - 1]; };
const id = () => new mongoose.Types.ObjectId();
const P = (rupees) => rupees * 100; // to paisa

const KID = ['2-3Y', '4-5Y', '6-7Y', '8-9Y'];
const STD = ['S', 'M', 'L', 'XL'];
const CATALOG = [
  // name, code, gender, category, season, sizes, colors, price PKR, seasonality, popularity, fabric, fit
  ['Lawn Kurta, Printed', 'LK-PR', 'women', 'Kurtas', 'Summer 26', STD, ['Indigo', 'Maroon', 'Ivory'], 3490, 'summer', 1.6, 'Lawn cotton', 'Regular'],
  ['Embroidered Kurta', 'EK-EM', 'women', 'Kurtas', 'All season', STD, ['Black', 'Teal', 'Mustard'], 5990, 'all', 1.0, 'Cotton', 'Regular'],
  ['Khaddar Shirt', 'KS-WN', 'women', 'Kurtas', 'Winter 26', STD, ['Rust', 'Olive', 'Navy'], 4490, 'winter', 1.3, 'Khaddar', 'Relaxed'],
  ['Cotton Trousers', 'CT-WM', 'women', 'Bottoms', 'All season', STD, ['White', 'Black', 'Beige'], 1990, 'all', 1.1, 'Cotton', 'Straight'],
  ['Linen Dupatta', 'LD-PL', 'women', 'Accessories', 'Summer 26', ['One'], ['Peach', 'Sky', 'Lilac', 'White'], 1290, 'summer', 0.8, 'Linen', 'Free'],
  ['Pashmina Shawl', 'PS-WN', 'women', 'Accessories', 'Winter 26', ['One'], ['Grey', 'Maroon', 'Camel'], 6990, 'winter', 1.0, 'Pashmina blend', 'Free'],
  ['Knit Cardigan', 'CK-KN', 'women', 'Knitwear', 'Winter 26', ['S', 'M', 'L'], ['Cream', 'Charcoal', 'Rose'], 4290, 'winter', 1.0, 'Acrylic wool', 'Regular'],
  ['Silk Kurti', 'SK-PR', 'women', 'Kurtas', 'Festive', ['S', 'M', 'L'], ['Emerald', 'Ruby', 'Gold'], 7490, 'all', 0.6, 'Silk', 'Slim'],
  ['Women Denim Jeans', 'DJ-WM', 'women', 'Bottoms', 'All season', ['26', '28', '30', '32'], ['Light', 'Dark', 'Black'], 3990, 'all', 1.0, 'Denim', 'Skinny'],
  ['Women Puffer Jacket', 'PJ-WM', 'women', 'Outerwear', 'Winter 26', STD, ['Black', 'Olive', 'Pink'], 8990, 'winter', 0.8, 'Nylon', 'Regular'],
  ['Denim Jacket', 'DJ-CL', 'men', 'Outerwear', 'Winter 26', STD, ['Black', 'Blue', 'Grey'], 7990, 'winter', 1.1, 'Denim', 'Classic'],
  ['Fleece Hoodie', 'FH-BS', 'men', 'Knitwear', 'Winter 26', ['S', 'M', 'L', 'XL', 'XXL'], ['Olive', 'Black', 'Grey', 'Navy'], 4990, 'winter', 1.5, 'Cotton fleece', 'Relaxed'],
  ['Cotton Polo', 'CP-PK', 'men', 'Tops', 'All season', ['S', 'M', 'L', 'XL', 'XXL'], ['White', 'Black', 'Navy', 'Maroon'], 2490, 'all', 1.3, 'Pique cotton', 'Regular'],
  ['Chino Trousers', 'CT-SL', 'men', 'Bottoms', 'All season', ['30', '32', '34', '36'], ['Khaki', 'Navy', 'Olive', 'Black'], 3990, 'all', 1.1, 'Cotton twill', 'Slim'],
  ['Kameez Shalwar', 'KM-WS', 'men', 'Eastern', 'All season', STD, ['White', 'Black', 'Grey', 'Brown'], 5490, 'all', 1.0, 'Wash & wear', 'Regular'],
  ['Graphic Tee', 'GT-BS', 'men', 'Tops', 'Summer 26', STD, ['White', 'Black', 'Sand'], 1490, 'summer', 1.2, 'Cotton jersey', 'Regular'],
  ['Oxford Shirt', 'OS-SL', 'men', 'Shirts', 'All season', STD, ['White', 'Blue', 'Pink'], 3290, 'all', 0.9, 'Oxford cotton', 'Slim'],
  ['Wool Sweater', 'WS-CN', 'men', 'Knitwear', 'Winter 26', ['M', 'L', 'XL'], ['Charcoal', 'Navy', 'Camel'], 5290, 'winter', 1.0, 'Wool blend', 'Regular'],
  ['Waistcoat', 'WC-ET', 'men', 'Eastern', 'Festive', STD, ['Black', 'Maroon', 'Grey'], 4990, 'all', 0.6, 'Jamawar', 'Tailored'],
  ['Bomber Jacket', 'BJ-NY', 'men', 'Outerwear', 'Winter 26', ['M', 'L', 'XL'], ['Black', 'Olive'], 8490, 'winter', 0.8, 'Nylon', 'Regular'],
  ['Track Pants', 'TP-AC', 'men', 'Bottoms', 'All season', STD, ['Black', 'Grey', 'Navy'], 2290, 'all', 0.9, 'Polyester', 'Tapered'],
  ['Cargo Shorts', 'CS-SM', 'men', 'Bottoms', 'Summer 26', ['30', '32', '34', '36'], ['Khaki', 'Olive'], 2190, 'summer', 0.7, 'Cotton', 'Relaxed'],
  ['Kids Printed Tee', 'KT-PR', 'kids', 'Kids', 'Summer 26', KID, ['Yellow', 'Blue', 'Red'], 1290, 'summer', 1.0, 'Cotton jersey', 'Regular'],
  ['Kids Hoodie', 'KH-FL', 'kids', 'Kids', 'Winter 26', KID, ['Red', 'Navy', 'Grey'], 2490, 'winter', 1.1, 'Fleece', 'Regular'],
  ['Kids Jeans', 'KJ-DN', 'kids', 'Kids', 'All season', KID, ['Blue', 'Black'], 1990, 'all', 0.8, 'Denim', 'Regular'],
  ['Kids Kurta Set', 'KK-ST', 'kids', 'Kids', 'Festive', KID, ['White', 'Mint', 'Peach'], 2790, 'all', 0.6, 'Cotton', 'Regular'],
  ['Kids Puffer Vest', 'KV-PF', 'kids', 'Kids', 'Winter 26', KID, ['Navy', 'Red'], 2990, 'winter', 0.8, 'Nylon', 'Regular'],
  ['Kids Pajama Set', 'KP-CT', 'kids', 'Kids', 'All season', KID, ['Blue', 'Pink'], 1690, 'all', 0.7, 'Cotton', 'Relaxed'],
];

const RETAILERS = [
  ['Al-Noor Garments', 'Sialkot', 800000, 30], ['Style Hub Traders', 'Lahore', 400000, 30], ['Rang Collection', 'Gujrat', 300000, 15],
  ['Zeenat Fabrics', 'Multan', 350000, 30], ['Faisal Cloth House', 'Faisalabad', 600000, 45], ['Karachi Fashion Point', 'Karachi', 900000, 30],
  ['Peshawar Bazaar Wear', 'Peshawar', 300000, 30], ['Rawal Garments', 'Rawalpindi', 500000, 30], ['City Style', 'Gujranwala', 250000, 15],
  ['Moda Mart', 'Islamabad', 700000, 45], ['Sahiwal Textile Corner', 'Sahiwal', 200000, 15], ['Bahawalpur Dress House', 'Bahawalpur', 250000, 30],
  ['Hyderabad Trends', 'Hyderabad', 400000, 30], ['Quetta Fashion Hub', 'Quetta', 200000, 30],
];

async function main() {
  await mongoose.connect(env.mongoUri);
  const db = mongoose.connection;
  console.log(`Seeding ${db.name} ...`);
  await db.dropDatabase();
  await require('../src/db/setup').setup(); // collections with DB-level validators + indexes

  const NOW = Date.now();
  const start = NOW - DAYS * DAY;

  // ---------- roles, locations, users ----------
  const roles = await Role.insertMany(DEFAULT_ROLES.map((r) => ({ ...r, isSystem: true })));
  const roleBy = Object.fromEntries(roles.map((r) => [r.key, r]));
  const [wh, gulberg, gujrat] = await Location.insertMany([
    { name: 'Warehouse', code: 'WH', type: 'warehouse', city: 'Lahore', address: 'Plot 14, Sundar Industrial Estate, Lahore' },
    { name: 'Gulberg shop', code: 'GLB', type: 'shop', city: 'Lahore', address: 'MM Alam Road, Gulberg III, Lahore' },
    { name: 'Gujrat shop', code: 'GRT', type: 'shop', city: 'Gujrat', address: 'GT Road, Gujrat' },
  ]);
  const shops = [gulberg, gujrat];

  const retailers = await Retailer.insertMany(RETAILERS.map(([name, city, limit, terms]) => ({
    name, city, creditLimit: P(name === 'Style Hub Traders' ? 1000000 : limit * 5), creditTermsDays: terms, balance: 0,
    contactName: pick(['Imran', 'Shahid', 'Nadia', 'Kamran', 'Farah', 'Adeel', 'Rabia']) + ' ' + pick(['Butt', 'Sheikh', 'Malik', 'Chaudhry', 'Qureshi']),
    phone: `03${ri(0, 4)}${ri(0, 9)}-${ri(1000000, 9999999)}`, address: `${ri(1, 200)} Main Bazaar, ${city}`,
  })));

  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const u = (name, email, roleKey, extra = {}) => ({ name, email, passwordHash: hash, roleKey, roleId: roleBy[roleKey]._id, ...extra });
  const users = await User.insertMany([
    u('Ayesha Khan', 'admin@stocksense.test', 'admin'),
    u('Bilal Ahmed', 'inventory@stocksense.test', 'inventory_manager'),
    u('Hamza Raza', 'gulberg.manager@stocksense.test', 'shop_manager', { locationIds: [gulberg._id] }),
    u('Usman Tariq', 'gulberg.sales@stocksense.test', 'salesperson', { locationIds: [gulberg._id] }),
    u('Sana Iqbal', 'gujrat.manager@stocksense.test', 'shop_manager', { locationIds: [gujrat._id] }),
    u('Ali Hassan', 'gujrat.sales@stocksense.test', 'salesperson', { locationIds: [gujrat._id] }),
    u('Al-Noor Garments', 'alnoor@retailer.test', 'retailer', { retailerId: retailers[0]._id }),
    u('Kashif Mehmood', 'dispatch@stocksense.test', 'dispatcher'),
  ]);
  const [admin, invMgr, glbMgr, glbSales, grtMgr, grtSales, alnoorUser, dispatcher] = users;
  await Retailer.updateOne({ _id: retailers[0]._id }, { $set: { userId: alnoorUser._id } });
  const shopStaff = { [gulberg._id]: [glbSales, glbSales, glbSales, glbMgr], [gujrat._id]: [grtSales, grtSales, grtSales, grtMgr] };

  // ---------- catalog ----------
  const catNames = [...new Set(CATALOG.map((c) => c[3]))];
  const cats = await Category.insertMany(catNames.map((name) => ({ name })));
  const catBy = Object.fromEntries(cats.map((c) => [c.name, c._id]));
  const products = [];
  const variants = [];
  CATALOG.forEach(([name, code, gender, cat, season, sizes, colors, price, seasonality, pop, fabric, fit], idx) => {
    const p = { _id: id(), name, code, gender, categoryId: catBy[cat], season, attributes: { fabric, fit }, status: 'active',
      description: `${name} in ${fabric.toLowerCase()}, ${fit.toLowerCase()} fit.`, launchedAt: new Date(start - ri(10, 200) * DAY + idx * 3600e3), createdBy: invMgr._id,
      _meta: { seasonality, pop } };
    products.push(p);
    for (const size of sizes) {
      for (const color of colors) {
        const adj = sizes.length > 1 && (size === 'XXL' || size === '36') ? 200 : 0;
        const sell = price + adj;
        variants.push({
          _id: id(), productId: p._id, sku: `${code}-${size.replace(/\s+/g, '')}-${color.slice(0, 3).toUpperCase()}`, size, color,
          sellingPrice: P(sell), wholesalePrice: P(Math.round((sell * 0.76) / 10) * 10), costPrice: P(Math.round((sell * (0.6 + rand() * 0.15)) / 10) * 10),
          minStock: sizes.length === 1 ? 10 : (size === 'M' || size === 'L' || size === '32' ? 15 : 8),
          _meta: { seasonality, pop: pop * (size === 'M' || size === 'L' ? 1.4 : size === 'XXL' ? 0.6 : 1) * (0.7 + rand() * 0.6) },
        });
      }
    }
  });
  // One draft product with no stock, as in the design
  const draft = { _id: id(), name: 'Kids Raincoat', code: 'KR-RN', gender: 'kids', categoryId: catBy.Kids, season: 'Winter 26', status: 'draft', attributes: { fabric: 'PU coated', fit: 'Regular' }, createdBy: invMgr._id, launchedAt: new Date(NOW + 20 * DAY) };
  await Product.insertMany([...products.map(({ _meta, ...p }) => p), draft]);
  await Variant.insertMany([...variants.map(({ _meta, ...v }) => v), ...['2-3Y', '4-5Y', '6-7Y'].map((size) => ({ productId: draft._id, sku: `KR-RN-${size}-YEL`, size, color: 'Yellow', sellingPrice: P(2290), wholesalePrice: P(1740), costPrice: P(1400), minStock: 8 }))]);
  const prodBy = Object.fromEntries(products.map((p) => [String(p._id), p]));
  const label = (v) => `${prodBy[String(v.productId)].name} · ${v.size} / ${v.color}`;

  // ---------- in-memory ledger ----------
  const stock = new Map(); // `${variant}:${location}` -> qty
  const movements = [];
  const keyOf = (v, l) => `${v}:${l}`;
  const get = (v, l) => stock.get(keyOf(v, l)) || 0;
  const mv = (v, loc, qty, type, at, ref, userId, reason) => {
    const k = keyOf(v._id, loc._id || loc);
    const bal = (stock.get(k) || 0) + qty;
    if (bal < 0) throw new Error('negative stock in seed');
    stock.set(k, bal);
    movements.push({ variantId: v._id, productId: v.productId, locationId: loc._id || loc, type, quantity: qty, balanceAfter: bal, reference: ref, userId, reason, createdAt: new Date(at) });
  };
  const openingAt = start - 2 * DAY;
  for (const v of variants) {
    mv(v, wh, ri(80, 220), 'opening', openingAt, { kind: 'opening' }, invMgr._id, 'Opening balance');
    for (const s of shops) mv(v, s, ri(18, 45), 'opening', openingAt, { kind: 'opening' }, invMgr._id, 'Opening balance');
  }

  const sales = []; const payments = []; const receipts = []; const audits = []; const transfers = [];
  let saleSeq = 0; let roSeq = 0; let cnSeq = 0; let rSeq = 0; let trSeq = 0;
  const nextSale = () => `${FORMATS.sale.prefix}${String(FORMATS.sale.start + (++saleSeq)).padStart(FORMATS.sale.pad, '0')}`;
  const nextRo = () => `${FORMATS.retailer_order.prefix}${String(FORMATS.retailer_order.start + (++roSeq)).padStart(FORMATS.retailer_order.pad, '0')}`;
  const nextR = () => `${FORMATS.receipt.prefix}${String(++rSeq).padStart(FORMATS.receipt.pad, '0')}`;
  const nextTr = () => `${FORMATS.transfer.prefix}${String(++trSeq).padStart(FORMATS.transfer.pad, '0')}`;
  const audit = (user, action, entity, recordId, recordRef, summary, at) => audits.push({ userId: user._id, userName: user.name, roleKey: user.roleKey, action, entity, recordId, recordRef, summary, createdAt: new Date(at) });
  const pkr = (p) => `PKR ${(p / 100).toLocaleString('en-PK')}`;

  const addReceipt = (sale, payment, user, at, locationName, customerName) => {
    const r = {
      _id: id(), number: nextR(), type: 'receipt', saleId: sale._id, saleNumber: sale.number, paymentId: payment._id, retailerId: sale.retailerId, locationId: sale.locationId,
      locationName, customerName, items: sale.lineItems.map((l) => ({ name: l.name, sku: l.sku, quantity: l.quantity, unitPrice: l.unitPrice, lineTotal: l.lineTotal })),
      saleTotal: sale.total, amount: payment.amount, method: payment.method, tendered: payment.tendered, change: payment.tendered ? payment.tendered - payment.amount : undefined,
      balanceAfter: sale.balanceDue, issuedAt: new Date(at), issuedBy: user._id, issuedByName: user.name, createdAt: new Date(at),
    };
    r.signature = sign(signedPayload(r));
    receipts.push(r);
    audit(user, 'receipt.issue', 'receipts', r._id, `${r.number} · ${sale.number}`, `${pkr(payment.amount)} · ${payment.method}`, at);
    return r;
  };

  const seasonalWeight = (v, dayIdx) => {
    const t = dayIdx / DAYS; // 0 = four months ago (August), 1 = today (December)
    const s = v._meta.seasonality === 'winter' ? 0.25 + 1.9 * t * t : v._meta.seasonality === 'summer' ? 1.5 - 1.1 * t : 1;
    return v._meta.pop * s;
  };
  const restockShop = (shop, at) => {
    for (const v of variants) {
      const have = get(v._id, shop._id);
      if (have < v.minStock + 4) {
        const want = v.minStock * 2 + ri(5, 15) - have;
        if (get(v._id, wh._id) < want + 10) mv(v, wh, ri(120, 200), 'receive', at - 3600e3, { kind: 'receive', number: `GRN-${ri(1000, 9999)}` }, invMgr._id, 'Received from factory');
        const tr = { _id: id(), number: nextTr(), variantId: v._id, productId: v.productId, fromLocationId: wh._id, toLocationId: shop._id, quantity: want, status: 'completed', requestedBy: shop === gulberg ? glbMgr._id : grtMgr._id, decidedBy: invMgr._id, decidedAt: new Date(at), createdAt: new Date(at - 6 * 3600e3), updatedAt: new Date(at) };
        transfers.push(tr);
        mv(v, wh, -want, 'transfer_out', at, { kind: 'transfer', id: tr._id, number: tr.number }, invMgr._id);
        mv(v, shop, want, 'transfer_in', at + 60e3, { kind: 'transfer', id: tr._id, number: tr.number }, invMgr._id);
      }
    }
  };
  const wallet = () => pick(['jazzcash', 'easypaisa']);

  // ---------- retailer orders schedule ----------
  const orderDays = new Set();
  for (let d = 2; d < DAYS; d += ri(1, 3)) orderDays.add(d);

  for (let d = 0; d <= DAYS; d += 1) {
    const dayStart = start + d * DAY;
    const pktMidnight = Math.floor((dayStart + PKT) / DAY) * DAY - PKT;
    const isToday = d === DAYS;
    const weekday = new Date(pktMidnight + PKT).getUTCDay();
    if (d > 0 && d % 7 === 0 && d < DAYS - 9) shops.forEach((s) => restockShop(s, pktMidnight + 9 * 3600e3));

    // --- shop sales ---
    for (const shop of shops) {
      const base = shop === gulberg ? 17 : 11;
      let n = Math.round(base * (weekday === 0 || weekday === 6 ? 1.35 : 1) * (0.75 + rand() * 0.5) * (1 + 0.25 * (d / DAYS)));
      const lastHour = isToday ? Math.min(21, Math.max(11, new Date(NOW + PKT).getUTCHours())) : 21;
      if (isToday) n = Math.round((n * (lastHour - 11)) / 10);
      const times = Array.from({ length: n }, () => pktMidnight + (11 * 3600e3) + rand() * (lastHour - 11) * 3600e3).filter((t) => t < NOW - 5 * 60e3).sort((a, b) => a - b);
      for (const at of times) {
        const nLines = weighted([1, 2, 3], [60, 30, 10]);
        const lines = [];
        for (let i = 0; i < nLines; i += 1) {
          const v = weighted(variants, variants.map((x) => seasonalWeight(x, d)));
          const qty = weighted([1, 2, 3], [78, 18, 4]);
          if (get(v._id, shop._id) < qty || lines.some((l) => String(l.variantId) === String(v._id))) continue;
          lines.push({ variantId: v._id, productId: v.productId, sku: v.sku, name: label(v), quantity: qty, unitPrice: v.sellingPrice, unitCost: v.costPrice, discount: 0, lineTotal: v.sellingPrice * qty, _v: v });
        }
        if (!lines.length) continue;
        if (rand() < 0.08) { const l = lines[0]; l.discount = Math.round(l.lineTotal * 0.1 / 1000) * 1000; l.lineTotal -= l.discount; }
        const staff = pick(shopStaff[shop._id]);
        const total = lines.reduce((s, l) => s + l.lineTotal, 0);
        const sale = { _id: id(), number: nextSale(), channel: 'shop', locationId: shop._id, lineItems: lines.map(({ _v, ...l }) => l), itemCount: lines.reduce((s, l) => s + l.quantity, 0),
          subtotal: total, discount: 0, total, amountPaid: total, amountPending: 0, amountRefunded: 0, balanceDue: 0, paymentStatus: 'paid', status: 'completed', dispatchStatus: 'none', createdBy: staff._id, createdAt: new Date(at), updatedAt: new Date(at) };
        for (const l of lines) mv(l._v, shop, -l.quantity, 'sale', at, { kind: 'sale', id: sale._id, number: sale.number }, staff._id);
        const method = rand() < 0.66 ? 'cash' : 'digital';
        const tendered = method === 'cash' ? Math.ceil(total / P(500)) * P(500) : undefined;
        const pay = { _id: id(), saleId: sale._id, saleNumber: sale.number, locationId: shop._id, method, provider: method === 'digital' ? wallet() : undefined, amount: total, tendered,
          status: 'completed', idempotencyKey: `seed-${sale.number}`, providerRef: method === 'digital' ? `MOCK-${sale.number}` : undefined, statusHistory: [{ status: 'completed', at: new Date(at), by: staff._id }], completedAt: new Date(at), recordedBy: staff._id, createdAt: new Date(at), updatedAt: new Date(at) };
        sales.push(sale); payments.push(pay);
        const rc = addReceipt(sale, pay, staff, at + 1000, shop.name, 'Walk-in customer');
        audit(staff, 'sale.create', 'sales', sale._id, `${sale.number} · ${shop.name} · ${pkr(total)}`, `${sale.itemCount} items · receipt ${rc.number}`, at);
      }
    }

    // --- retailer orders (ship from warehouse) ---
    if (orderDays.has(d)) {
      const at = pktMidnight + ri(10, 17) * 3600e3 + ri(0, 59) * 60e3;
      if (at > NOW - 30 * 60e3) continue;
      const r = d > DAYS - 6 ? retailers[pick([0, 1])] : pick(retailers);
      const nLines = ri(3, 8);
      const lines = [];
      for (let i = 0; i < nLines; i += 1) {
        const v = weighted(variants, variants.map((x) => seasonalWeight(x, d)));
        if (lines.some((l) => String(l.variantId) === String(v._id))) continue;
        const qty = ri(6, 24);
        if (get(v._id, wh._id) < qty + 25) mv(v, wh, ri(150, 250), 'receive', at - 2 * 3600e3, { kind: 'receive', number: `GRN-${ri(1000, 9999)}` }, invMgr._id, 'Received from factory');
        lines.push({ variantId: v._id, productId: v.productId, sku: v.sku, name: label(v), quantity: qty, unitPrice: v.wholesalePrice, unitCost: v.costPrice, discount: 0, lineTotal: v.wholesalePrice * qty, _v: v });
      }
      const total = lines.reduce((s, l) => s + l.lineTotal, 0);
      const age = DAYS - d;
      const sale = { _id: id(), number: nextRo(), channel: 'retailer', locationId: wh._id, retailerId: r._id, lineItems: lines.map(({ _v, ...l }) => l), itemCount: lines.reduce((s, l) => s + l.quantity, 0),
        subtotal: total, discount: 0, total, amountPaid: 0, amountPending: 0, amountRefunded: 0, balanceDue: total, paymentStatus: 'unpaid', status: 'completed',
        dispatchStatus: age > 7 ? 'delivered' : age > 3 ? 'dispatched' : age > 1 ? 'packed' : 'confirmed', dueDate: new Date(at + r.creditTermsDays * DAY), createdBy: admin._id, createdAt: new Date(at), updatedAt: new Date(at) };
      for (const l of lines) mv(l._v, wh, -l.quantity, 'sale', at, { kind: 'sale', id: sale._id, number: sale.number }, admin._id);
      sales.push(sale);
      audit(admin, 'order.create', 'sales', sale._id, `${sale.number} · ${r.name} · ${pkr(total)}`, `${sale.itemCount} pcs`, at);
      // payments: older orders settled, newer partly paid or on credit
      const paidShare = r.name === 'Style Hub Traders' && age < 40 ? 0 : r.name === 'Al-Noor Garments' && age < 10 ? 0.6 : age > 45 ? 1 : age > 15 ? weighted([0.4, 0.6, 1], [40, 30, 30]) : weighted([0, 0.3, 0.6], [45, 30, 25]);
      let remaining = Math.round((total * paidShare) / P(1000)) * P(1000);
      if (paidShare === 1) remaining = total;
      const nPays = remaining === 0 ? 0 : ri(1, Math.min(3, Math.max(1, Math.floor(age / 7))));
      let payAt = at;
      for (let i = 0; i < nPays && remaining > 0; i += 1) {
        const amount = i === nPays - 1 ? remaining : Math.round(remaining / (nPays - i) / P(1000)) * P(1000);
        payAt = Math.min(NOW - 3600e3, payAt + ri(1, Math.max(1, Math.floor(age / nPays))) * DAY);
        const method = weighted(['bank_transfer', 'cash', 'digital'], [55, 30, 15]);
        const pay = { _id: id(), saleId: sale._id, saleNumber: sale.number, retailerId: r._id, locationId: wh._id, method, provider: method === 'digital' ? wallet() : undefined, amount,
          reference: method === 'bank_transfer' ? `IBFT-${ri(100000, 999999)}` : undefined, status: 'completed', idempotencyKey: `seed-${sale.number}-${i}`, providerRef: method === 'digital' ? `MOCK-${sale.number}-${i}` : undefined,
          statusHistory: [{ status: method === 'bank_transfer' ? 'pending' : 'completed', at: new Date(payAt), by: admin._id }, ...(method === 'bank_transfer' ? [{ status: 'completed', at: new Date(payAt + 3600e3), by: admin._id }] : [])],
          completedAt: new Date(payAt), recordedBy: admin._id, createdAt: new Date(payAt), updatedAt: new Date(payAt) };
        sale.amountPaid += amount; sale.balanceDue -= amount; remaining -= amount;
        payments.push(pay);
        addReceipt(sale, pay, admin, payAt, wh.name, r.name);
        audit(admin, 'payment.record', 'payments', pay._id, `${sale.number} · ${pkr(amount)}`, 'completed', payAt);
      }
      // A couple of recent COD payments still pending delivery confirmation
      if (age <= 4 && sale.balanceDue > 0 && rand() < 0.4) {
        const amount = sale.balanceDue;
        payments.push({ _id: id(), saleId: sale._id, saleNumber: sale.number, retailerId: r._id, locationId: wh._id, method: 'cod', amount, status: 'pending', idempotencyKey: `seed-${sale.number}-cod`,
          statusHistory: [{ status: 'pending', at: new Date(at), by: admin._id }], recordedBy: admin._id, createdAt: new Date(at), updatedAt: new Date(at) });
        sale.amountPending = amount;
      }
      sale.paymentStatus = sale.balanceDue === 0 ? 'paid' : sale.amountPaid > 0 ? 'partial' : 'unpaid';
    }
  }

  // ---------- one cancelled retailer order with a refund (credit note) ----------
  const refundable = sales.find((s) => s.channel === 'retailer' && s.paymentStatus === 'paid' && s.createdAt < NOW - 12 * DAY && s.createdAt > NOW - 30 * DAY);
  if (refundable) {
    const at = refundable.createdAt.getTime() + 4 * DAY;
    refundable.status = 'cancelled'; refundable.cancelledAt = new Date(at); refundable.cancelReason = 'Returned: wrong sizes delivered'; refundable.dispatchStatus = 'returned';
    for (const l of refundable.lineItems) mv(variants.find((v) => String(v._id) === String(l.variantId)), wh, l.quantity, 'cancel_restore', at, { kind: 'sale', id: refundable._id, number: refundable.number }, admin._id, 'Order cancelled');
    for (const p of payments.filter((x) => String(x.saleId) === String(refundable._id) && x.status === 'completed')) {
      p.status = 'refunded'; p.statusHistory.push({ status: 'refunded', at: new Date(at), by: admin._id, note: refundable.cancelReason });
      const orig = receipts.find((r) => String(r.paymentId) === String(p._id));
      const cn = { ...orig, _id: id(), number: `${FORMATS.credit_note.prefix}${String(++cnSeq).padStart(FORMATS.credit_note.pad, '0')}`, type: 'credit_note', originalReceiptId: orig._id, originalReceiptNumber: orig.number, issuedAt: new Date(at), createdAt: new Date(at) };
      delete cn.signature; cn.signature = sign(signedPayload(cn));
      receipts.push(cn);
      refundable.amountRefunded += p.amount; refundable.amountPaid -= p.amount;
    }
    refundable.balanceDue = 0; refundable.paymentStatus = 'refunded';
    audit(admin, 'sale.cancel', 'sales', refundable._id, refundable.number, refundable.cancelReason, at);
  }

  // ---------- deliveries: one dispatch run per retailer order, with crew, lane, ETA and history ----------
  const CREW = [['Imran Khan', '0300-4512398', 'LEA-4521', 'Shehzore'], ['Naveed Akhtar', '0321-7789012', 'LES-1187', 'Hino 300'], ['Zahid Hussain', '0333-2290456', 'LHR-9034', 'Shehzore'],
    ['Waqas Ali', '0345-6612780', 'LEB-3310', 'Isuzu NPR'], ['Shakeel Ahmed', '0301-8843215', 'LEC-7719', 'Hino 300']];
  const dispatches = [];
  const H = 3600e3;
  const orders = sales.filter((x) => x.channel === 'retailer').sort((a, b) => a.createdAt - b.createdAt);
  // The newest open orders make a live board: one just placed, one packed, three trucks on the road
  const live = orders.filter((x) => x.status === 'completed').slice(-5).reverse();
  live.forEach((x, i) => { x.dispatchStatus = i === 0 ? 'confirmed' : i === 1 ? 'packed' : 'dispatched'; });
  for (const sale of orders) {
    const r = retailers.find((x) => String(x._id) === String(sale.retailerId));
    const route = planRoute(wh.city, r.city);
    const at = sale.createdAt.getTime();
    const [dName, dPhone, plate, vType] = pick(CREW);
    const by = { byId: dispatcher._id, byName: dispatcher.name };
    const d = { _id: id(), number: `DSP-${String(dispatches.length + 1).padStart(4, '0')}`, saleId: sale._id, saleNumber: sale.number, retailerId: r._id, retailerName: r.name,
      originLocationId: wh._id, originName: wh.name, itemCount: sale.itemCount, status: 'confirmed', route, createdBy: admin._id,
      history: [{ status: 'confirmed', at: new Date(at), byId: admin._id, byName: admin.name, note: 'Order placed' }], createdAt: new Date(at), updatedAt: new Date(at) };
    const final = sale.status === 'cancelled' ? 'delivered' : sale.dispatchStatus;
    const step = ['confirmed', 'packed', 'dispatched', 'delivered'].indexOf(final);
    if (step >= 1) { d.packedAt = new Date(Math.min(NOW - H, at + ri(3, 8) * H)); d.history.push({ status: 'packed', at: d.packedAt, ...by }); }
    if (step >= 2) {
      d.driver = { name: dName, phone: dPhone }; d.vehicle = { plate, type: vType };
      // Trucks still out are somewhere along the lane right now; older ones left the morning after packing
      d.dispatchedAt = final === 'dispatched' ? new Date(NOW - rand() * route.durationMin * 60e3 * 0.9) : new Date(d.packedAt.getTime() + ri(10, 18) * H);
      d.eta = new Date(d.dispatchedAt.getTime() + route.durationMin * 60e3);
      if (d.packedAt > d.dispatchedAt || final === 'dispatched') { d.packedAt = new Date(d.dispatchedAt.getTime() - ri(1, 3) * H); d.history[1].at = d.packedAt; }
      d.history.push({ status: 'dispatched', at: d.dispatchedAt, ...by, note: `${dName} · ${plate}` });
    }
    if (step >= 3) {
      d.deliveredAt = new Date(d.dispatchedAt.getTime() + route.durationMin * 60e3 * weighted([0.85, 0.95, 1.05, 1.3], [30, 40, 20, 10]));
      d.deliveryMinutes = Math.round((d.deliveredAt - d.dispatchedAt) / 60e3); d.onTime = d.deliveredAt <= d.eta;
      d.history.push({ status: 'delivered', at: d.deliveredAt, ...by, note: d.onTime ? undefined : 'Held up on the motorway' });
    }
    if (sale.status === 'cancelled') { d.returnedAt = sale.cancelledAt; d.history.push({ status: 'returned', at: sale.cancelledAt, byId: admin._id, byName: admin.name, note: `Order cancelled: ${sale.cancelReason}` }); }
    d.status = d.history[d.history.length - 1].status;
    d.updatedAt = d.history[d.history.length - 1].at;
    dispatches.push(d);
  }

  // ---------- final stock shaping: a realistic handful of low / out-of-stock items ----------
  const finalAt = NOW - 26 * 3600e3;
  const pairs = [];
  for (const v of variants) for (const loc of [wh, ...shops]) pairs.push([v, loc]);
  const winterHot = variants.filter((v) => v._meta.seasonality === 'winter').sort((a, b) => b._meta.pop - a._meta.pop);
  const forceOut = [[winterHot[0], gulberg], [winterHot[1], shops[1]], [winterHot[3], wh]];
  const forceLow = [[variants.find((v) => v.sku.startsWith('LK-PR-M')), gujrat], [winterHot[2], gulberg], [winterHot[4], gujrat], [winterHot[5], wh], [variants.find((v) => v.sku.startsWith('CP-PK-S')), wh], [winterHot[6], gulberg], [winterHot[7], gujrat]];
  const forced = new Set([...forceOut, ...forceLow].map(([v, l]) => keyOf(v._id, l._id)));
  for (const [v, loc] of pairs) {
    const k = keyOf(v._id, loc._id);
    const have = get(v._id, loc._id);
    if (forced.has(k)) continue;
    if (have < v.minStock) {
      const want = v.minStock + ri(6, 20) - have;
      if (loc === wh) mv(v, wh, want + 40, 'receive', finalAt, { kind: 'receive', number: `GRN-${ri(1000, 9999)}` }, invMgr._id, 'Received from factory');
      else {
        if (get(v._id, wh._id) < want + v.minStock + 5) mv(v, wh, want + 80, 'receive', finalAt - 3600e3, { kind: 'receive', number: `GRN-${ri(1000, 9999)}` }, invMgr._id, 'Received from factory');
        const tr = { _id: id(), number: nextTr(), variantId: v._id, productId: v.productId, fromLocationId: wh._id, toLocationId: loc._id, quantity: want, status: 'completed', requestedBy: loc === gulberg ? glbMgr._id : grtMgr._id, decidedBy: invMgr._id, decidedAt: new Date(finalAt), createdAt: new Date(finalAt - 3 * 3600e3), updatedAt: new Date(finalAt) };
        transfers.push(tr);
        mv(v, wh, -want, 'transfer_out', finalAt, { kind: 'transfer', id: tr._id, number: tr.number }, invMgr._id);
        mv(v, loc, want, 'transfer_in', finalAt + 60e3, { kind: 'transfer', id: tr._id, number: tr.number }, invMgr._id);
      }
    }
  }
  for (const [v, loc] of forceOut) { const have = get(v._id, loc._id); if (have > 0) mv(v, loc, -have, 'adjustment_out', finalAt + 2 * 3600e3, { kind: 'adjustment' }, invMgr._id, 'Stock count correction'); }
  for (const [v, loc] of forceLow) {
    const target = Math.max(1, Math.floor(v.minStock / 2) - 1);
    const have = get(v._id, loc._id);
    if (have > target) mv(v, loc, target - have, 'adjustment_out', finalAt + 2 * 3600e3, { kind: 'adjustment' }, invMgr._id, pick(['Damaged', 'Stock count correction']));
    else if (have < target) mv(v, loc, target - have, 'adjustment_in', finalAt + 2 * 3600e3, { kind: 'adjustment' }, invMgr._id, 'Found in count');
  }
  for (const m of movements.filter((x) => x.type.startsWith('adjustment'))) audit(invMgr, 'stock.adjust', 'stock_levels', null, `${variants.find((v) => String(v._id) === String(m.variantId)).sku}`, `${m.quantity > 0 ? '+' : ''}${m.quantity} · ${m.reason}`, m.createdAt.getTime());

  // Two pending transfer requests from shops
  for (const [v, loc, mgr] of [[forceOut[0][0], gulberg, glbMgr], [forceLow[0][0], gujrat, grtMgr]]) {
    const at = NOW - ri(1, 5) * 3600e3;
    transfers.push({ _id: id(), number: nextTr(), variantId: v._id, productId: v.productId, fromLocationId: wh._id, toLocationId: loc._id, quantity: ri(10, 20), status: 'requested', note: 'Customers asking, please send before the weekend', requestedBy: mgr._id, createdAt: new Date(at), updatedAt: new Date(at) });
    audit(mgr, 'transfer.request', 'stock_transfers', null, transfers[transfers.length - 1].number, `${label(v)} to ${loc.name}`, at);
  }

  // ---------- write everything ----------
  // Suppliers; each stock receipt is credited to one of them.
  const suppliers = await Supplier.insertMany([
    ['Sialkot Denim Mills', 'Sialkot', ['Denim'], 45], ['Faisalabad Knitwear', 'Faisalabad', ['Knitwear', 'Hoodies', 'T-shirts'], 30],
    ['Lahore Stitching Unit', 'Lahore', ['Shirts', 'Kurta'], 30], ['Karachi Textile Co.', 'Karachi', ['Fabric', 'Trousers'], 60],
    ['Gujranwala Kids Wear', 'Gujranwala', ['Kids'], 30],
  ].map(([name, city, supplies, paymentTermsDays], i) => ({ code: `SUP-${String(i + 1).padStart(3, '0')}`, name, city, supplies, paymentTermsDays, contactPerson: 'Sales desk', phone: `0300-55500${i + 1}` })));
  for (const m of movements.filter((x) => x.type === 'receive')) {
    const v = variants.find((x) => String(x._id) === String(m.variantId));
    const sup = /denim|jean/i.test(label(v)) ? suppliers[0] : pick(suppliers.slice(1));
    m.supplierId = sup._id; m.reason = `Received from ${sup.name}`;
  }
  movements.sort((a, b) => a.createdAt - b.createdAt);
  const clean = (o) => { if (Array.isArray(o)) return o.map(clean); if (o && typeof o === 'object' && !(o instanceof Date) && !(o instanceof mongoose.Types.ObjectId)) return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, clean(v)])); return o; };
  const chunk = async (Model, docs, size = 2000) => { for (let i = 0; i < docs.length; i += size) await Model.collection.insertMany(clean(docs.slice(i, i + size)), { ordered: false }); };
  await chunk(StockMovement, movements);
  await StockLevel.insertMany([...stock.entries()].map(([k, q]) => { const [variantId, locationId] = k.split(':'); return { variantId, locationId, productId: variants.find((v) => String(v._id) === variantId).productId, quantity: q }; }));
  await chunk(Sale, sales.map((x) => ({ ...x, returnedAmount: 0, lineItems: x.lineItems.map((l) => ({ ...l, returnedQty: 0, returnableQty: l.quantity })) })));
  await chunk(Payment, payments);
  await chunk(Receipt, receipts);
  await chunk(StockTransfer, transfers);
  await chunk(Dispatch, dispatches);
  // Raw inserts skip the model's hook, so give each row its retention date here (see auditLog.model.js).
  await chunk(AuditLog, audits.sort((a, b) => a.createdAt - b.createdAt).map((a) => ({ ...a, expiresAt: AuditLog.expiryFor(a.action, a.createdAt) })));

  // Retailer balances = sum of open balances
  for (const r of retailers) {
    const bal = sales.filter((s) => String(s.retailerId) === String(r._id) && s.status === 'completed').reduce((s, x) => s + x.balanceDue, 0);
    await Retailer.updateOne({ _id: r._id }, { $set: { balance: bal } });
  }

  await Counter.insertMany([
    { _id: 'sale', seq: saleSeq }, { _id: 'retailer_order', seq: roSeq }, { _id: 'receipt', seq: rSeq },
    { _id: 'credit_note', seq: cnSeq }, { _id: 'transfer', seq: trSeq }, { _id: 'supplier', seq: 5 }, { _id: 'dispatch', seq: dispatches.length },
  ]);

  // Alerts from the current stock
  const { lowStockScan } = require('../src/jobs');
  await lowStockScan();
  await Notification.create({ roleKeys: ['admin'], type: 'credit', severity: 'warning', title: 'Style Hub Traders', message: 'Check credit: large unpaid balance', link: '/sales?tab=retailers', dedupeKey: `credit:${retailers[1]._id}` });

  console.log(`  ${products.length + 1} products, ${variants.length + 3} variants, 3 locations`);
  console.log(`  ${sales.filter((s) => s.channel === 'shop').length} shop sales, ${roSeq} retailer orders, ${payments.length} payments, ${receipts.length} receipts`);
  console.log(`  ${dispatches.length} deliveries (${dispatches.filter((x) => x.status === 'dispatched').length} on the road now)`);
  console.log(`  ${movements.length} stock movements, ${transfers.length} transfers, ${audits.length} audit entries`);
  console.log('\nDemo logins (password for all: ' + DEMO_PASSWORD + ')');
  for (const x of users) console.log(`  ${x.roleKey.padEnd(18)} ${x.email}`);
  await mongoose.disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
