# StockSense: AI-driven inventory and business management (clothing brand)

Working code for the FYP 50% milestone, built from the Architecture Document, the Technical Requirements
Document and the approved UI design (black/white with an orange accent).

| Folder | What it is | Stack |
|---|---|---|
| `backend/` | REST API, the only service that touches MongoDB | Node 22, Express 5, Mongoose 9, Zod 4, JWT, bcrypt, Helmet, node-cron |
| `web/` | Desktop web app (dashboard, products, stock, sales, insights, settings) | React 19, Vite, React Router, TanStack Query, Axios |
| `mobile/` | Android app for shop staff and retailers | Expo SDK 58, React Native, React Navigation, SecureStore |
| `database/` | Standalone database layer: Mongoose models, validators, services, seed, ER diagrams (`database/docs/`) and edge-case tests | Node, Mongoose |
| `docs/` | Project documents: Requirements, Technical Requirements, Architecture (v2 in `Architecture_Document.md` and `.docx`), 30% progress report | PDF, DOCX |
| `ml/` | Random forest sales forecast, trained on the Kaggle store-item benchmark mapped onto the catalogue | Python, scikit-learn |
| `ai-service/` | Forecasts and the read-only AI assistant (Qwen 2.5 3B, 4-bit, through Ollama). Node reaches it only through `integrations/aiGateway.js` | Python, FastAPI, PyMongo |

JavaScript only (no TypeScript). All money is stored as integer paisa.

## 1. Start MongoDB (replica set)

Transactions need a replica set. Pick one:

* **Docker** (easiest): `docker compose up -d` in this folder. It starts `mongo:7` with `--replSet rs0` and runs `rs.initiate()` for you.
* **Local mongod**: `mongod --replSet rs0 --dbpath ./data`, then once in `mongosh`: `rs.initiate()`.
* **Atlas M0**: free cluster; paste its URI into `backend/.env` as `MONGO_URI`.

## 2. Backend

```bash
cd backend
cp .env.example .env        # change the three secrets
npm install
npm run db:setup            # optional: creates collections with DB-level validators + indexes and checks existing data
npm run seed                # drops and refills the database (runs the same setup first)
npm run dev                 # http://localhost:4000/api/v1
npm test                    # 72 tests on the replica set (database stocksense_test)
```

The seed creates 3 locations (Warehouse, Gulberg shop, Gujrat shop), 29 products with 315 size × colour variants,
14 retailers, 5 suppliers, about 4,100 shop sales and 60 retailer orders over the last 4 months (winter wear rising towards
December), partial payments, signed receipts, transfers and a stock ledger that adds up exactly.

**Demo logins** (password `Password@123` for all):

| Role | Email |
|---|---|
| Admin | admin@stocksense.test |
| Inventory manager | inventory@stocksense.test |
| Shop manager (Gulberg) | gulberg.manager@stocksense.test |
| Salesperson (Gulberg) | gulberg.sales@stocksense.test |
| Shop manager / salesperson (Gujrat) | gujrat.manager@ / gujrat.sales@stocksense.test |
| Retailer (Al-Noor Garments) | alnoor@retailer.test |
| Dispatch staff | dispatch@stocksense.test |

## 3. Web app

```bash
cd web
npm install
npm run dev                 # http://localhost:5173 (proxies /api to :4000)
```

## 4. Android app

```bash
cd mobile
npm install
cp .env.example .env        # set EXPO_PUBLIC_API_URL
npx expo start              # scan the QR with Expo Go on an Android phone
```

* Android emulator: `EXPO_PUBLIC_API_URL=http://10.0.2.2:4000/api/v1`
* Real phone on the same Wi-Fi: `EXPO_PUBLIC_API_URL=http://<laptop LAN IP>:4000/api/v1`, and add that origin to nothing (CORS only matters for browsers).
* Quick preview in a browser: `npx expo start --web` (add `http://localhost:8081` to `CORS_ORIGINS` in `backend/.env`).

Screens: Sign in, Home, New sale (size/colour picker with live stock), Receipt (QR stamp, share), Stock (per-location, request transfer),
Receipts, Assistant (Phase 2 placeholder on mobile; the web app has the working chat panel), Notifications, and a Retailer account view when a retailer signs in.

## What works now

* **Auth**: JWT access token (15 min) + rotating refresh token (httpOnly cookie on web, SecureStore on Android), 5 wrong tries lock the account for 15 minutes, rate limits, Helmet, CORS.
* **Access control**: roles are data (`roles` collection) and are editable in Settings; every endpoint checks one permission string (PBAC); shop staff only work in their own shop, retailers only see their own records, cost price is hidden from roles without `product:view_cost` (ABAC).
* **Catalogue**: products with size × colour variants, selling / wholesale / cost price, per-variant minimum stock, draft products.
* **Stock**: append-only `stock_movements` ledger plus cached `stock_levels`, updated in the same transaction; conditional update blocks negative stock; adjust (with reason), receive, transfer requests and approval; ledger view.
* **Sales**: shop sales (paid in full: cash or JazzCash/Easypaisa through the mock provider) and staff-entered retailer orders (wholesale price, credit limit check, optional upfront payment).
* **Payments**: partial payments, state machine `pending → completed → refunded`, `pending → failed`; COD and bank transfer stay pending until confirmed; idempotency keys; a sale can never be over-paid, even by two people at once.
* **Receipts**: one immutable receipt per completed payment, sequential numbers, HMAC-SHA256 signature shown as a round StockSense digital seal (VERIFIED or VOID, with the receipt number, issue date and signature fingerprint) on web, print and mobile, QR to a public `/verify/:number` page that shows the same seal; refunds create credit notes and never change the original. The seal is tamper-evident, not an FBR e-invoice; see `docs/Digital_Seal_and_Legal_Recognition.md`.
* **Returns**: partial returns per line (`POST /sales/:id/returns`). Each line's `returnableQty` is decremented with a conditional update, so nothing can be returned twice, even by two staff at once. Restockable items go back to stock (`sale_return` movement); damaged items are written off. The return value first comes off any unpaid balance (retailer credit), and the rest is refunded with a refund payment and its own signed credit note. Revenue on the dashboard and reports is net of returns.
* **Suppliers**: supplier list with codes `SUP-001…`, add and edit, pick a supplier when receiving stock, units received in the last 90 days.
* **Database-level rules**: `backend/src/db/validators.js` puts `$jsonSchema` + `$expr` validators on MongoDB itself (stock never negative, ledger sign matches the movement type, `balanceDue = total − returned − paid`, returned + returnable = sold, a retailer order must name its retailer, receipt signatures are 64 hex chars, prices and money are whole paisa ≥ 0). They hold even for writes that skip Mongoose, like mongosh or Compass.
* **Dispatch**: every retailer order gets a delivery record (`DSP-0001…`) with the warehouse → retailer lane (planned km and drive time from city coordinates), driver, vehicle, packed / dispatched / ETA / delivered times and a status history. Steps go `confirmed → packed → dispatched → delivered` (packing can be skipped, delivery cannot); a truck can't leave without a driver and a vehicle, and the ETA is set when it does. The order's `dispatchStatus` follows in the same transaction, and cancelling an order closes its delivery as returned. A Dispatch staff role (`dispatch:read`, `dispatch:manage`) runs the board without seeing money or editing stock. The web app has a Dispatch board, the 3D truck shows the real crew and ETA, the Map draws lanes from delivery history and places each truck on the road along its lane by how far it is through its trip (simulated from dispatch time and ETA; there is no GPS), and retailers see their own delivery history. `npm run db:setup` adds the new role and permissions to a database seeded before this.
* **Cancel**: restores stock, refunds completed payments with credit notes, voids pending ones, all in one transaction.
* **Notifications**: low-stock and out-of-stock alerts after every stock change and an hourly scan; transfer and credit alerts.
* **Dashboard and reports**: live sales today vs yesterday, stock by location, low stock, receivables, 7/14/30-day chart, trending products (30-day growth formula with a minimum-volume rule), sales and gross-profit report, audit log search.
* **Audit**: every important write records an audit entry in the same transaction; audit log, ledger and receipts block updates and deletes at the model level.

## Required tests (backend/tests)

`npm test` runs on Node's built-in test runner against the replica set. It covers the 4 payment tests and the 4 receipt tests from the
Architecture Document section 10, plus auth lockout, refresh rotation, permissions, cost hiding, ledger, negative stock, low-stock alerts,
transfers, over-payment races, declined wallet payments and idempotent retries, partial and racing returns, damaged returns,
retailer returns that reduce the balance, return permissions, suppliers, dispatch steps, ETAs, late trucks and dispatch permissions, and the database rejecting bad writes made outside the app.
(Jest's sandbox breaks the MongoDB driver's handshake, so the suite uses `node --test` with a tiny Jest-style `expect` helper.)

## 5. AI service (forecasts and assistant)

See [`ai-service/README.md`](ai-service/README.md) for the full setup, including installing Ollama and Qwen.
Short version: train the model (`cd ml && python train.py`), start `uvicorn app.main:app --port 8001` in `ai-service/`,
and set `AI_SERVICE_URL` and the same `AI_SHARED_SECRET` in `backend/.env` and `ai-service/.env`.
Without it the web app still works: the Ask button replies that the assistant is offline and Insights says forecasts are offline.

## Not built yet

Live GPS tracking, PDF/CSV export, FCM push (needs an Expo development build), real JazzCash/Easypaisa sandbox, assistant on mobile. API docs: Swagger UI at `/api/docs` on the backend.

## Layout

```
backend/src/
  app.js, server.js
  config/        env, db, permissions (catalogue + default roles)
  middleware/    auth (JWT + permission), validate (Zod), scope (ABAC), error
  utils/         money, hmac, transaction, pagination, ApiError
  integrations/  payment/ (PaymentProvider, mockProvider), aiGateway.js
  jobs/          hourly low-stock scan
  modules/       auth, catalog, inventory, parties, sales, payments, receipts, notifications, audit, dashboard, account, chat, insights
backend/seed/    synthetic clothing data
backend/tests/   node:test suites
web/src/         api, auth, components, pages
ml/              random forest training (train.py, stocksense_ml/)
ai-service/app/  FastAPI: forecaster.py, assistant/ (templates, intent, llm, grounding), db.py (read-only), security.py
mobile/src/      api, auth, components, navigation, screens
```
