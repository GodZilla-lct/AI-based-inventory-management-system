# MongoDB database: AI-driven clothing inventory system

Mongoose 9 schemas, database-level validators, reference transaction services, edge-case tests
and a synthetic seed for the clothing brand (own shops + retailers). CommonJS, plain JavaScript.

## Folder map

| Path | What it is |
|---|---|
| `src/models/` | 27 Mongoose models, one file per collection, all indexes declared in the schema |
| `src/models/plugins/common.js` | `money()` (integer paisa), `qty()`, `auditFields` (createdBy/updatedBy + timestamps), `immutable` (append-only) |
| `src/config/enums.js` | every enum (statuses, methods, movement types, allowed payment transitions) |
| `src/config/permissions.js` | permission strings and the 5 default roles (Admin, Inventory manager, Shop manager, Salesperson, Retailer) |
| `src/db/validators.js` | `$jsonSchema` + `$expr` rules MongoDB enforces even if Mongoose is bypassed |
| `src/db/setup.js` | creates collections + validators, builds indexes, creates counters (safe to re-run) |
| `src/db/roles.js` | writes a mongosh script for a least-privilege app user (insert+find only on ledger, audit, receipts) |
| `src/services/` | reference implementations of the transactional flows (sale, payment, confirm, return, cancel, transfer, reconcile) |
| `test/edge-cases.test.js` | 22 tests on a real replica set: oversell, last-unit race, duplicate payment, over-return, tampered receipt... |
| `seed/` | 180 days of synthetic clothing data through the real services |
| `docs/` | ER diagrams (Mermaid source, SVG, PNG) |

## Run it

MongoDB must be a replica set (transactions). Locally: `mongod --replSet rs0 --dbpath ./data` then once `rs.initiate()` in mongosh, or use Atlas M0.

```bash
npm install
export MONGO_URI="mongodb://127.0.0.1:27017/inventory?replicaSet=rs0"
export RECEIPT_HMAC_SECRET="at-least-32-random-characters-here"
npm run db:setup          # collections, validators, indexes, counters
npm run seed -- --reset   # ~2 minutes: 36 products, 571 variants, ~4,600 shop sales, ~110 retailer orders
MONGO_URI="mongodb://127.0.0.1:27017/inventory_test?replicaSet=rs0" npm test
```

Seeded logins (password `Password123!`, development only): `admin@demo.pk`, `inventory@demo.pk`,
`sara.glb@demo.pk` / `hina.grt@demo.pk` (shop managers), `zain.glb@demo.pk` / `usman.grt@demo.pk` (salespeople), `alnoor@demo.pk` (retailer).

## Using it in the backend

```js
const { Sale, Variant } = require('./models');
const { createSale } = require('./services/sales.service');
const { sale, receipt } = await createSale(req.user, { channel: 'shop', locationId, lines, idempotencyKey, payment });
```

Connect with `{ autoIndex: false }` in production and run `npm run db:setup` on deploy instead.
Mongoose 9 note: middleware no longer receives `next`; hooks here are synchronous functions that throw.
