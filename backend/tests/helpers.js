// Tests run against a real MongoDB replica set (transactions need one).
// Default: the local single-node replica set, database "stocksense_test". Override with MONGO_URI_TEST.
process.env.NODE_ENV = 'test';
process.env.MONGO_URI = process.env.MONGO_URI_TEST || 'mongodb://localhost:27017/stocksense_test?replicaSet=rs0';
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const request = require('supertest');
const { createApp } = require('../src/app');
const { DEFAULT_ROLES } = require('../src/config/permissions');
const Role = require('../src/modules/auth/role.model');
const User = require('../src/modules/auth/user.model');
const Location = require('../src/modules/inventory/location.model');
const Product = require('../src/modules/catalog/product.model');
const Variant = require('../src/modules/catalog/variant.model');
const Retailer = require('../src/modules/parties/retailer.model');
const inventory = require('../src/modules/inventory/inventory.service');
const { runInTransaction } = require('../src/utils/transaction');

const PASSWORD = 'Password@123';

async function setup() {
  await mongoose.connect(process.env.MONGO_URI);
  await mongoose.connection.dropDatabase();
  await require('../src/db/setup').setup(); // collections with DB-level validators + indexes
  const roles = await Role.insertMany(DEFAULT_ROLES);
  const roleBy = Object.fromEntries(roles.map((r) => [r.key, r]));
  const [wh, shop, other] = await Location.insertMany([
    { name: 'Warehouse', code: 'WH', type: 'warehouse' }, { name: 'Gulberg shop', code: 'GLB', type: 'shop' }, { name: 'Gujrat shop', code: 'GRT', type: 'shop' },
  ]);
  const retailer = await Retailer.create({ name: 'Al-Noor Garments', city: 'Sialkot', creditLimit: 100000000, creditTermsDays: 30 });
  const hash = await bcrypt.hash(PASSWORD, 4);
  const mk = (email, roleKey, extra = {}) => ({ name: email.split('@')[0], email, passwordHash: hash, roleKey, roleId: roleBy[roleKey]._id, ...extra });
  await User.insertMany([
    mk('admin@t.test', 'admin'), mk('inv@t.test', 'inventory_manager'), mk('sales@t.test', 'salesperson', { locationIds: [shop._id] }),
    mk('mgr@t.test', 'shop_manager', { locationIds: [shop._id] }), mk('ret@t.test', 'retailer', { retailerId: retailer._id }), mk('lock@t.test', 'salesperson', { locationIds: [shop._id] }),
    mk('dispatch@t.test', 'dispatcher'),
  ]);
  const product = await Product.create({ name: 'Denim Jacket', code: 'DJ-CL', gender: 'men', status: 'active' });
  const [v1, v2] = await Variant.insertMany([
    { productId: product._id, sku: 'DJ-CL-M-BLK', size: 'M', color: 'Black', sellingPrice: 799000, wholesalePrice: 600000, costPrice: 500000, minStock: 5 },
    { productId: product._id, sku: 'DJ-CL-L-BLK', size: 'L', color: 'Black', sellingPrice: 799000, wholesalePrice: 600000, costPrice: 500000, minStock: 5 },
  ]);
  const app = createApp();
  return { app, wh, shop, other, retailer, product, v1, v2 };
}

async function setStock(variant, location, qty) {
  const StockLevel = require('../src/modules/inventory/stockLevel.model');
  const cur = (await StockLevel.findOne({ variantId: variant._id, locationId: location._id }))?.quantity || 0;
  if (qty === cur) return;
  await runInTransaction((s) => inventory.move(s, { variantId: variant._id, productId: variant.productId, locationId: location._id, delta: qty - cur, type: qty > cur ? 'receive' : 'adjustment_out', reference: { kind: 'receive' } }));
}

async function login(app, email) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD, client: 'mobile' });
  if (!res.body.success) throw new Error(`login failed for ${email}: ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken;
}

const teardown = async () => { await mongoose.disconnect(); };

module.exports = { setup, teardown, login, setStock, request };
