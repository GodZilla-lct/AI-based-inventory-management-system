# Architecture Document

**StockSense: AI-Driven Inventory and Business Management (Clothing Retail)**

| Item | Detail |
|---|---|
| Team | Muhammad Talha (23014119-173), Muhammad Sohaib (23014119-090), Ahmed Mehdi (23014119-166) |
| Supervisor | Ms. Ammarah Javed, Department of Computer Science, University of Gujrat |
| Version | v2, 20 December 2026. Updated to match the code on the `phase-2` branch |
| Replaces | Draft v1 (50% milestone, `Architecture_Document.pdf`) |

### What changed since v1

| Area | v1 (planned) | v2 (built) |
|---|---|---|
| Backend layers | Routes, controllers, services, repositories | Three layers: routes, services, models (Section 4.1) |
| Tests | Jest, Supertest, mongodb-memory-server | Node's built-in `node:test` runner with Supertest, against a real MongoDB replica set (Section 10) |
| Roles | Admin, manager, inventory, sales, dispatch, auditor, retailer | Admin, inventory manager, shop manager, salesperson, dispatch staff, retailer (Section 7) |
| AI data access | FastAPI calls Node's API with the user's token | FastAPI reads MongoDB through a read-only user, with a 60-second service token from Node (Section 6.5) |
| Trends | Formula only, no model | Random forest demand forecast trained on a public dataset, plus the live 30-day trend (Section 9) |
| LLM | Qwen 2.5 7B, function calling | Qwen 2.5 3B (4-bit) in Ollama, fixed query templates, grounding check (Section 6.5) |
| Dispatch | Later phase | Built: dispatch records, driver and vehicle, routes, live map (Section 6.7) |
| API docs | Planned | Swagger UI at `/api/docs` (Section 4.4) |

## 1. Purpose and key decisions

This document describes the system as built: its components, how they talk to each other, the backend structure, the data model, security, payments and receipts, the AI service and ML pipeline, dispatch, testing and the repository layout.

### 1.1 Business context

The business is a clothing brand that sells through its own shops (walk-in sales entered by staff) and through retailers (business customers who buy in bulk on credit). Every product has variants by size and colour, and stock, prices and alerts work per variant. There is no consumer online store. Retailers can sign in to a self-service account to see their own orders, payments, receipts and deliveries.

### 1.2 Decisions that shape the architecture

| Decision | Choice | Reason |
|---|---|---|
| Product model | Parent product with size × colour variants | Stock, price and alerts work per variant |
| Sales channels | Own shops and retailer orders, both entered by staff | Matches the business |
| Backend | Node.js and Express 5, modular monolith | One deployable unit for a small team |
| Writes to MongoDB | Only Node | One place for permissions, transactions and audit |
| AI service | Separate Python FastAPI service, read-only database user | Python for ML; cannot change data |
| LLM | Qwen 2.5 3B (4-bit) on Ollama, local | Free, runs on an 8 GB laptop, no data leaves the machine |
| Mobile | React Native with Expo, Android | iOS not required |
| Connectivity | Online only | No offline sync |
| Budget | PKR 0, free and open-source tools only | TRD constraint |

## 2. Technology stack

| Layer | Choice | Notes |
|---|---|---|
| Web app | React 19, Vite, Tailwind CSS, TanStack Query, Axios, React Router | Dashboard, Products, Stock, Sales, Dispatch, Network map, Insights, Settings, Account |
| Mobile app | React Native, Expo, React Navigation, Expo SecureStore | Home, New sale, Stock, Receipts, Notifications, Assistant, Account |
| Backend | Node.js 22, Express 5 | REST under `/api/v1` |
| Validation | Zod 4 | Every request body; the same schemas generate the API docs |
| ODM | Mongoose 9 | Plus MongoDB `$jsonSchema` validators set up by `src/db/setup.js` |
| Database | MongoDB 7, single-node replica set | Needed for transactions |
| Auth | JWT access token (15 min) and rotating refresh token (7 days) | bcrypt password hashes, lockout after repeated failures |
| API protection | Helmet, CORS, express-rate-limit | Stricter limit on login |
| Jobs | node-cron | Hourly low-stock scan |
| AI service | Python 3.12, FastAPI, PyMongo, PyJWT | Forecasts and the assistant |
| ML | scikit-learn random forest, pandas | `ml/` |
| LLM runtime | Ollama with `qwen2.5:3b-instruct-q4_K_M` | Optional: the assistant falls back to plain template answers |
| Tests | `node:test` + Supertest (backend), Pytest + mongomock (AI service) | Section 10 |
| CI | GitHub Actions | Backend tests, web build, AI service tests |
| API docs | OpenAPI 3.1 and Swagger UI | `/api/docs`, `/api/docs.json` |

## 3. System architecture

### 3.1 Component diagram

```
 ┌──────────────────────┐      ┌──────────────────────────┐
 │ Web app (React/Vite) │      │ Mobile app (Expo/Android)│
 └──────────┬───────────┘      └────────────┬─────────────┘
            │  HTTPS, JSON, Bearer access token                │
            ▼                                                  ▼
 ┌────────────────────────────────────────────────────────────────┐
 │ Node.js + Express API  (modular monolith, /api/v1)             │
 │ auth · RBAC/PBAC/ABAC · Zod · business rules · transactions    │
 │ audit · notifications · node-cron · aiGateway · Swagger UI     │
 └───────┬──────────────────────────┬──────────────────┬──────────┘
         │ read/write               │ service token     │ interface
         ▼                          ▼ (HS256, 60 s)     ▼
 ┌───────────────┐       ┌────────────────────────┐  ┌──────────────────┐
 │ MongoDB 7     │◄──────│ FastAPI ai-service     │  │ PaymentProvider  │
 │ replica set   │ read- │ forecasts · assistant  │  │ mock now; Jazz-  │
 │ (transactions)│ only  │ random forest model    │  │ Cash/Easypaisa   │
 └───────────────┘ user  └───────────┬────────────┘  │ later            │
                                     │               └──────────────────┘
                                     ▼
                           ┌────────────────────┐
                           │ Ollama: Qwen 2.5 3B│
                           └────────────────────┘
```

### 3.2 Components

| Component | Responsibility |
|---|---|
| Web app | Screens for admins, managers, sales and dispatch staff, and retailers. Shows only what the user's permissions allow. |
| Mobile app | Shop sales, stock checks, receipts with QR, alerts, assistant, retailer account. Keeps the refresh token in SecureStore. |
| Node API | Authentication, authorization, validation, business rules, transactions, audit, notifications, scheduled jobs, the only gateway to the AI service. |
| MongoDB | The one database for all business data. |
| ai-service | Serves the forecast model and answers assistant questions with fixed, read-only query templates. |
| Ollama | Runs Qwen locally. Only picks a template when the keyword rules cannot, and phrases the numbers the template returned. |
| PaymentProvider | Interface for digital wallets. The mock provider is used now. |

### 3.3 Communication rules

- Clients call only Node. They never reach the ai-service or Ollama.
- Only Node writes to MongoDB. The ai-service reads through a database user that can only `find` on seven collections.
- Node calls the ai-service only through `backend/src/integrations/aiGateway.js`, with a service token it signs per request (Section 6.5).
- Secrets live in `.env` files that are not committed. Each part has a `.env.example`.
- Routes never change data themselves. Every change goes through a service function.
- The payment provider is never called inside a database transaction.

## 4. Backend architecture

### 4.1 Three layers

```
 Request ─► middleware ─► Routes ─► Services ─► Models (Mongoose) ─► MongoDB
            helmet, cors,  URL,       business rules,  schemas, indexes,
            rate limit,    permission, transactions,   append-only and
            authenticate,  Zod         audit, calls to  DB validators
            validate                   other services
```

1. **Routes** (`*.routes.js`) map a URL to a service call. Each route declares one permission with `requirePermission('stock:adjust')` and validates input with `validate(zodSchema)`. Routes hold no business logic.
2. **Services** (`*.service.js`) hold the business rules. They open transactions with `runInTransaction`, apply the data scope (which shops or retailer the user may see), write audit entries, and call other modules only through those modules' services. For example, `sale.service` calls `inventory.service.move` to take stock.
3. **Models** (`*.model.js`) define Mongoose schemas and indexes. MongoDB `$jsonSchema` validators in `src/db/validators.js` enforce the money and stock rules a second time, in the database itself.

The v1 plan had separate controller and repository layers. They were merged into routes and services because they added files without adding rules.

Cross-cutting code: `middleware/` (auth, scope, validate, error), `utils/` (ApiError, money, hmac, time in Pakistan, pagination, transaction), `integrations/` (aiGateway, payment provider), `jobs/` (node-cron).

### 4.2 Modules

| Module | Responsibility | Main collections |
|---|---|---|
| auth | Login, refresh, logout, lockout, users, editable roles | users, roles, sessions |
| catalog | Products, variants, categories, SKUs | products, variants, categories |
| inventory | Locations, stock ledger, adjustments, receiving, transfers | locations, stock_levels, stock_movements, stock_transfers |
| parties | Retailers (credit limit, balance) and suppliers | retailers, suppliers |
| sales | Shop sales, retailer orders, cancellations, returns | sales, sale_returns |
| payments | Payment state machine, idempotency, refunds, provider interface | payments |
| receipts | Signed receipts, credit notes, public QR verify | receipts |
| dispatch | Delivery runs, driver and vehicle, routes and ETAs | dispatches |
| notifications | In-app alerts, low-stock alerts, device tokens | notifications |
| dashboard | Summary, sales series, trends, profit report (read only) | |
| insights | Forecasts and reorder suggestions from the ai-service | |
| chat | Assistant sessions, server-side history, logs, feedback | chat_sessions, chat_messages |
| account | Retailer self-service view | |
| audit | Append-only audit log and search | audit_logs |

### 4.3 API conventions

- REST over JSON under `/api/v1`.
- Every response is `{ success, data, error, meta }`, with a machine-readable `error.code` such as `INSUFFICIENT_STOCK`, `IDEMPOTENCY_KEY_REUSED` or `REFUND_EXCEEDS_PAID`.
- Pagination with `page` and `limit`, filters as query parameters.
- Money is always an integer in paisa (1 PKR = 100 paisa).
- Report dates are Pakistan days (Asia/Karachi), whatever the server's timezone.
- Every write that matters records an audit entry in the same transaction.

### 4.4 API documentation

Swagger UI is served at **`/api/docs`**, and the raw OpenAPI 3.1 file at `/api/docs.json`. The spec is built in `backend/src/docs/openapi.js` from the list of routes, and every request body is generated from the same Zod schema the route validates with, so the docs cannot drift from the code. Each operation names the permission it needs, and the public ones (login, refresh, receipt verify, health) are marked as needing no token. A test (`tests/docs.test.js`) checks that both URLs answer.

## 5. Data model

All money fields are integers in paisa. The collections that matter most:

| Collection | Key fields |
|---|---|
| users | name, email, passwordHash, roleKey, roleId, locationIds[], retailerId, status, failedLogins, lockedUntil |
| roles | key, name, dataScope (`all`, `assigned_locations`, `own_retailer`), permissions[] |
| sessions | userId, tokenHash, client, expiresAt, revokedAt (one per refresh token) |
| products | name, code, categoryId, gender, season, attributes, launchedAt, imageUrl, status |
| variants | productId, sku (unique), size, color, sellingPrice, wholesalePrice, costPrice, minStock, status |
| locations | name, code, type (warehouse or shop), city, status |
| stock_levels | variantId, locationId, quantity (unique on variant + location, never negative) |
| stock_movements | variantId, locationId, type, delta, reference, userId. Append-only ledger |
| sales | number, channel, locationId, retailerId, lineItems[] (quantity, returnedQty, returnableQty, unitCost snapshot), total, amountPaid, amountPending, amountRefunded, returnedAmount, balanceDue, paymentStatus, dispatchStatus, status |
| sale_returns | saleId, lines[] (quantity, unitRefund, condition), balanceReduced, refundAmount, creditNoteId. Append-only |
| payments | saleId, kind (payment or refund), method, amount, status, idempotencyKey (unique), providerRef, statusHistory[] |
| receipts | number (unique), type (receipt or credit_note), saleId, paymentId, items, amounts, signature (HMAC-SHA256) |
| dispatches | number, saleId (unique), retailerId, originLocationId, status, driver, vehicle, route (from, to, distanceKm, durationMin), eta, statusHistory[] |
| notifications | userId or roleKeys[], locationId, type, severity, dedupeKey, readBy[], resolvedAt |
| chat_messages | sessionId, userId, role, text, template, params, query, data, grounded, answeredBy, feedback |
| audit_logs | userId, action, entity, recordId, recordRef, before, after. Append-only |

### 5.1 Data rules

- **Stock ledger.** Quantity is never edited directly. Every change adds a `stock_movements` row and updates `stock_levels` in the same transaction, with a conditional update that blocks negative stock.
- **Sale balance.** The database validator enforces `balanceDue = total − returnedAmount − amountPaid` and that no money field is negative.
- **Append-only.** `audit_logs`, `stock_movements`, `sale_returns` and receipts have no update or delete path.
- **Returns.** `returnableQty` is decremented conditionally, so two returns at the same moment cannot return more than was sold.
- **Unique indexes.** SKU, payment idempotency key, provider reference, receipt number, dispatch number and one dispatch per sale.

## 6. Key flows

### 6.1 Sale

1. The client sends the items, location and payment. Node checks the token, the `sale:create` permission, the shop scope and the Zod schema.
2. For a digital wallet, Node calls the PaymentProvider first, outside any transaction.
3. One transaction takes stock (conditional per variant and location), writes the ledger rows, the sale, the payment, the receipt if the payment is complete, and the audit entry. Write conflicts are retried.
4. After commit, the low-stock check runs and creates or refreshes alerts.

A retailer order follows the same path and also checks the credit limit (`credit:override` can allow more) and creates a dispatch record.

### 6.2 Payments

```
pending ──► completed ──► refunded
   └──────► failed
```

- Partial payments are separate payments against the balance. Cash on delivery and bank transfers stay pending until confirmed.
- A payment key replays only the same request. Reusing a key for a different amount, method or sale is rejected with 409.
- A declined wallet attempt is saved as failed and does not hold the key, so the cashier can retry.
- A refund can never take back more than is still paid on the sale. If a return already paid part of it back, the API answers 409 `REFUND_EXCEEDS_PAID` before the provider is asked.

### 6.3 ACID

| Property | How |
|---|---|
| Atomicity | Sale, payment, stock, receipt and audit in one `withTransaction`; any failure rolls back everything |
| Consistency | State machine, conditional updates and database validators |
| Isolation | Snapshot isolation; two sales of the last unit conflict and only one succeeds |
| Durability | Write concern `majority` on the replica set |
| Idempotency | Unique keys on payments, returns and receipts |

### 6.4 Receipts

- A receipt is issued when a payment completes, and a credit note when money is refunded. The original never changes.
- Each receipt is signed with HMAC-SHA256 (`RECEIPT_HMAC_SECRET`). The QR code links to the public `GET /receipts/verify/:number`, which recomputes the signature.
- Limits: this is not a legally recognised digital signature and is not connected to FBR.

### 6.5 AI assistant

```
User ─► Node POST /api/v1/chat
        │ loads the last 10 turns from chat_messages (never from the client)
        │ signs a 60 s service token: user id, role, permissions, data scope
        ▼
     ai-service POST /chat
        1. pick a template (keyword rules; otherwise Qwen picks from a fixed list)
        2. match product, shop, size and colour against the real catalogue
        3. check the template's permission and run its read-only query, scoped to the user
        4. Qwen explains the returned numbers, and only those
        5. grounding check: any number not in the data → use the template's plain sentence
        6. log the turn
        ▼
Node saves both turns with the full trace and returns the reply
```

Templates: `stock_level`, `low_stock`, `sales_summary`, `top_products`, `product_info`, `retailer_balances`, `sales_forecast`, `reorder_suggestions`, `help`. Each needs a permission, for example `stock:read` or `sale:read`.

### 6.6 AI safety design

| Risk | Control |
|---|---|
| The model writes or reads data it should not | The model never writes queries. It can only choose a fixed template, and the template builds the query. |
| A bug or prompt injection reaches the database | The ai-service connects as `stocksense_ai`, which can only `find` in products, variants, categories, locations, stock_levels, sales and retailers. It cannot see users, sessions, payments, receipts or the audit log. With `AI_REQUIRE_READONLY_DB=1` the service refuses to start if its user could write. |
| Heavy or unsafe queries | `app/db.py` allows only `find` and `aggregate` on that list, rejects `$out`, `$merge` and `$lookup` into other collections, and caps each query at 3 seconds and 500 documents. |
| A user sees another shop's or retailer's data | The service token carries the user's permissions and data scope, and every template applies the same scope as Node. Cost price is shown only with `product:view_cost`. |
| A stolen user token is replayed at the ai-service | The user's own token is never forwarded. Node signs a separate HS256 token that lives 60 seconds, with a fixed issuer and audience. |
| Forged chat history | History is stored in `chat_messages` and sent by Node; the client cannot inject earlier assistant turns. |
| Made-up numbers | `grounding.py` checks every number in the reply against the data. If one is not there, the plain template sentence is used and the turn is logged with `grounded: false`. |
| Accountability | Every turn (question, template, parameters, query, data, reply, timings) is logged in `chat_messages` and `logs/assistant.jsonl`. Admins read it at `GET /chat/logs`, with the grounded rate and thumbs up/down totals. |
| LLM is down | The assistant still answers, using the template's own sentence. |

### 6.7 Dispatch

- Each retailer order gets one dispatch record (`DSP-…`) when it is created.
- Dispatch staff assign a driver and a vehicle, then move the run through `confirmed → packed → dispatched → delivered` (or `returned`). Each step is stored in `statusHistory` with who did it and when, and the sale's `dispatchStatus` follows it in the same transaction.
- The route is estimated from the origin's and the retailer's city: straight-line distance × 1.3 for roads, at 50 km/h, plus 30 minutes of handling. That gives the distance, the duration and the ETA.
- The web Dispatch board and the live map show trucks along their lanes from this progress. There is no GPS; positions are estimated from the dispatch time and ETA.
- Cancelling an order closes its dispatch. Retailers see their own deliveries in their account.

### 6.8 Notifications

- Low-stock and out-of-stock alerts are created after every stock-out and by an hourly scan. There is one open alert per variant and location.
- The hourly scan does not mark read alerts unread again. An alert becomes unread only when it gets worse (low stock becomes out of stock), and it is resolved when stock is back above the minimum.
- Alerts go to roles and are limited to the user's locations.

## 7. Security and access control

### 7.1 Authentication

- bcrypt password hashes. After repeated wrong passwords the account locks for 15 minutes.
- Access tokens last 15 minutes. Refresh tokens rotate on every use and are stored hashed in `sessions`: in an httpOnly cookie on web and in SecureStore on mobile.
- Changing a user's password or deactivating them revokes all their sessions.
- The mobile app signs out only when the server rejects the refresh token, not when the network drops.

### 7.2 Authorization: RBAC, PBAC and ABAC

- **RBAC.** Roles are data in the `roles` collection, and an admin can edit their permissions in Settings.
- **PBAC.** There are 33 permission strings (`backend/src/config/permissions.js`). Each endpoint checks one.
- **ABAC.** Each role has a data scope. `assigned_locations` limits shop staff to their shops; a `locationId` for another shop in the request is refused, not obeyed. `own_retailer` limits retailers to their own records. Cost price needs `product:view_cost`.

### 7.3 Roles

| Role | Scope | Can do |
|---|---|---|
| Admin | All | Everything except the retailer account |
| Inventory manager | All | Products and cost, stock, receiving, transfers and approvals, suppliers, dispatch, dashboard, assistant |
| Shop manager | Assigned shops | Sales, cancellations, returns, payments, confirmations and refunds, transfer requests, dashboard, assistant |
| Salesperson | Assigned shops | Sales and payments, stock and receipts, dashboard, assistant |
| Dispatch staff | All | Dispatch board and map, assign drivers and vehicles, move deliveries; read locations, retailers and products. Nothing about money or stock edits |
| Retailer | Own retailer | Own orders, payments, refunds, receipts and deliveries; catalogue; assistant |

### 7.4 Audit and data protection

- Audit entries are written in the same transaction as the change and cannot be edited or deleted.
- The assistant obeys the same scope rules and is logged in full.
- Backups use `mongodump` for the prototype.

## 8. ML pipeline

| Step | Detail |
|---|---|
| Data | Kaggle "Store Item Demand Forecasting Challenge": 913,000 daily rows, 50 items in 10 stores, 2013 to 2017. `stocksense_ml/data.py` downloads it from public mirrors and checks its MD5. |
| Mapping | Items 1 to 28 become the 28 seeded products; stores 1 and 2 become the Gulberg and Gujrat shops. Winter products are shifted 26 weeks so they peak in January, and dates are moved so the data ends on 13 Dec 2026. 460,320 rows are kept. |
| Features | Product, category, gender, season, store; calendar features; last year's same day, week and four-week averages; 91- and 365-day sales levels. Every lag is at least 351 days old, so one model forecasts up to 350 days ahead. |
| Model | `RandomForestRegressor(n_estimators=100, max_depth=16, min_samples_leaf=20, max_features=0.6)` |
| Evaluation | Trained up to 14 Jun 2026, tested on the last 26 weeks it never saw. |
| Output | `artifacts/model.joblib` (not in git), `artifacts/metrics.json`, `reports/metrics.md` |
| Serving | The ai-service loads the model for `/insights/forecast`, `/insights/reorder` and the assistant's forecast templates. Node exposes them at `/api/v1/insights/*`. |

Accuracy on the test period (daily units per product per store):

| Model | MAE | RMSE | WAPE | R² |
|---|---|---|---|---|
| Random forest | 6.61 | 8.59 | 10.6% | 0.934 |
| Baseline: same day last year | 8.80 | 11.50 | 14.2% | 0.881 |

Weekly, the forest's WAPE is 4.9% against 6.1% for the baseline. The data is a public benchmark mapped onto the catalogue, not the brand's own sales, and the model should be retrained once the app has a year or more of real sales.

Reorder suggestions compare each variant's shop stock with its forecast demand for the next 7 to 90 days (28 by default) plus its minimum stock. The dashboard's trending list stays a simple formula: units in the last 30 days against the 30 days before, skipping products under 20 units.

## 9. Repository structure

```
AI-based-inventory-management-system/
├── .github/workflows/
│   ├── ci.yml              backend tests on a MongoDB replica set, web build
│   └── ai-service.yml      quick model training, then Pytest
├── backend/
│   ├── src/
│   │   ├── app.js          middleware, Swagger UI, routes
│   │   ├── server.js
│   │   ├── config/         env, db, permissions and default roles
│   │   ├── db/             setup.js, validators.js ($jsonSchema rules)
│   │   ├── docs/           openapi.js
│   │   ├── integrations/   aiGateway.js, payment/ (interface + mock)
│   │   ├── jobs/           node-cron low-stock scan
│   │   ├── middleware/     auth, scope, validate, error
│   │   ├── modules/        one folder per module (Section 4.2)
│   │   └── utils/          ApiError, money, hmac, time, pagination, transaction
│   ├── seed/               synthetic clothing data
│   └── tests/              node:test suites
├── web/src/                api/, components/, pages/
├── mobile/src/             api/, auth/, screens/
├── ai-service/
│   ├── app/                main.py, security.py, db.py, forecaster.py
│   │   └── assistant/      intent, templates, catalog, llm, grounding, service
│   ├── scripts/            create_readonly_user.js
│   └── tests/
├── ml/                     train.py, stocksense_ml/, artifacts/, reports/
├── database/               standalone database layer and ER diagrams
└── docs/                   requirements, this document, progress reports
```

## 10. Testing and CI

| Part | Tool | What is tested |
|---|---|---|
| Backend | `node:test` (Node's built-in runner) + Supertest, run one file at a time against a real single-node MongoDB replica set | Auth and lockout, permissions and shop scope, stock ledger, payments and idempotency, receipts, returns, dispatch, chat, regression tests for the review bugs, API docs |
| AI service | Pytest with mongomock and a scripted fake LLM | Template routing, numbers matching the data, shop and retailer scoping, cost hiding, follow-ups, grounding fallback, LLM down, service-token checks, read-only guard, forecast and reorder endpoints |
| Web | Vite production build | The app compiles |

`node:test` replaced Jest because it is built into Node, needs no extra packages, and runs the async Supertest suites without configuration. Tests use a real replica set instead of mongodb-memory-server so that transactions and database validators behave as in production.

GitHub Actions runs on every push to `phase-2` and `main` and on every pull request:

- **CI**: starts `mongo:7` with `--replSet rs0` in Docker, waits for a primary, then `npm test` in `backend/`, and builds the web app.
- **AI service**: trains a quick model, then runs Pytest.

Required payment and receipt tests from v1 are all covered: forced failure rolls back, the last unit is sold once, duplicate confirmations are ignored, invalid transitions are rejected, a tampered receipt fails verification, receipt numbers stay unique under concurrency, and a refund creates a credit note without changing the original.

## 11. Deployment and environment

Everything runs locally for now.

| Service | Local setup |
|---|---|
| MongoDB | Single-node replica set (Docker or local install) |
| Backend | `npm run dev` in `backend/` (port 4000) |
| Web | `npm run dev` in `web/` (Vite) |
| Mobile | Expo on an Android device or emulator |
| ai-service | `uvicorn app.main:app --port 8001`, reachable only by Node |
| Ollama | `ollama pull qwen2.5:3b-instruct-q4_K_M` |

Main environment variables: `MONGO_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `RECEIPT_HMAC_SECRET`, `AI_SERVICE_URL`, `AI_SHARED_SECRET` (backend); `AI_MONGO_URI`, `AI_SHARED_SECRET`, `AI_REQUIRE_READONLY_DB`, `OLLAMA_URL`, `OLLAMA_MODEL` (ai-service).

## 12. Scope

**Built:** authentication and editable roles; products with variants; stock ledger, receiving, transfers and suppliers; low-stock alerts; shop sales and retailer orders with credit limits; partial payments, refunds, returns and cancellations; signed receipts with public QR check; dashboard, profit report and trends; audit log; retailer self-service; dispatch board and map; demand forecasts, reorder suggestions and the AI assistant; API docs.

**Still placeholders:** real JazzCash and Easypaisa payments (mock provider), live GPS tracking (estimated positions), FCM push (needs an Expo development build), PDF and CSV export.

**Out of scope:** consumer online store, offline mode, iOS, hosting.

## 13. Risks and mitigation

| Risk | Mitigation |
|---|---|
| Small LLM gives wrong answers | Fixed templates, grounding check, plain-template fallback, full logs |
| Forecasts are trained on public data | Stated in the report; retrain on real sales when available |
| Laptop load (backend, emulator, LLM together) | 4-bit 3B model; the assistant works without Ollama |
| Payment provider access not available | Mock provider behind the `PaymentProvider` interface |
| Unreviewed AI-generated code | Automated tests and CI on every push, manual review |
| Demo credentials on the login page | Kept for the demo; remove before any deployment |
