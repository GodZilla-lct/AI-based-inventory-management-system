# ai-service: StockSense forecasts and AI assistant

A FastAPI service with two jobs:

1. **Forecasts.** It serves the random forest from `ml/` (`/predict`, `/insights/forecast`, `/insights/reorder`).
2. **Assistant.** It answers questions about stock, sales, prices, balances and forecasts with
   Qwen 2.5 3B (4-bit) running locally in Ollama (`/chat`).

Only the Node backend calls it, through `backend/src/integrations/aiGateway.js`. Browsers and the
mobile app never reach it.

## How a question is answered

```
User ──► Node POST /api/v1/chat ──► ai-service POST /chat
          │ loads the last 10 turns       │ 1. pick a template   (keyword rules; else Qwen chooses from a JSON enum)
          │ from chat_messages            │ 2. match product / shop / size / colour against the real catalogue
          │ signs a 60 s service token    │ 3. run the template's read-only query (scoped to the user's shops)
          │                               │ 4. Qwen explains the returned numbers, and only those
          │ ◄── reply + template + query  │ 5. grounding check: any number not in the data → use the plain answer
          │     + data + grounded         │ 6. append to logs/assistant.jsonl
          └ saves both turns and the full trace in chat_messages
```

**The model never touches the database.** It can only choose one of these fixed templates
(`app/assistant/templates.py`); the template builds the Mongo query itself:

| Template | Answers | Permission |
|---|---|---|
| `stock_level` | Stock of a product, by size / colour / shop | `stock:read` |
| `low_stock` | Variants at or below minimum stock | `stock:read` |
| `sales_summary` | Sales, units and revenue over a period | `sale:read` |
| `top_products` | Best sellers over a period | `sale:read` or `dashboard:read` |
| `product_info` | Prices, sizes, colours (cost only with `product:view_cost`) | `product:read` |
| `retailer_balances` | Who owes how much (a retailer sees only their own) | `retailer:read` or `account:own` |
| `sales_forecast` | Expected units from the random forest | `dashboard:read` |
| `reorder_suggestions` | Variants whose stock won't cover forecast demand + minimum | `stock:read` |
| `help` | What the assistant can answer for this role | `chat:use` |

### Safety

* **Read-only MongoDB user.** `scripts/create_readonly_user.js` creates `stocksense_ai`, which can only
  `find` in products, variants, categories, locations, stock_levels, sales and retailers. It cannot see
  users, sessions, payments, receipts or the audit log, and cannot write anything. With
  `AI_REQUIRE_READONLY_DB=1` the service refuses to start if its user could write; `/health` shows the check.
* **Read-only code path.** `app/db.py` only offers `find` and `aggregate` on that list, rejects `$out`
  and `$merge` (and `$lookup` into other collections), caps queries at 3 s and 500 documents.
* **No user token is forwarded.** Node signs a service token (HS256, `AI_SHARED_SECRET`, 60 s) with the
  user's role, permissions and data scope. Every template applies the same rules as Node:
  shop staff only see their own shop, retailers only their own records, cost price only for roles that may see it.
* **Chat history lives on the server.** Node stores it in `chat_messages` and sends it here; the client
  cannot inject earlier "assistant" turns.
* **Hallucination check.** `app/assistant/grounding.py` collects every number in Qwen's answer; if one is
  not in the data (or the question), the reply falls back to the template's own sentence and the turn is
  logged with `grounded: false`.
* **Logs.** Every turn (question, template, parameters, the exact query, the data, the reply, timings) is
  written to `logs/assistant.jsonl` here and to `chat_messages` in MongoDB. Admins can read it at
  `GET /api/v1/chat/logs` (with totals: grounded rate, answers by the LLM, denials, latency, thumbs up/down).

## Set up on your laptop

### 1. Python and the model

```bash
cd ml
pip install -r requirements.txt
python train.py                 # downloads the Kaggle data (17 MB) and trains, about a minute
                                # writes artifacts/model.joblib and artifacts/history.csv.gz (not in git)
cd ../ai-service
pip install -r requirements.txt
cp .env.example .env            # Windows: copy .env.example .env
```

### 2. Ollama and Qwen 2.5 3B (4-bit)

1. Install Ollama from https://ollama.com/download (Windows, macOS or Linux). It runs in the background on port 11434.
2. Pull the model (about 1.9 GB):
   ```bash
   ollama pull qwen2.5:3b-instruct-q4_K_M
   ```
3. Check it answers: `ollama run qwen2.5:3b-instruct-q4_K_M "Say hello"`.

It runs on a CPU with 8 GB RAM; the first answer after a restart takes longer while the model loads.
To try another model, set `OLLAMA_MODEL` in `.env`.

### 3. Read-only database user (recommended)

With MongoDB auth enabled, as an admin:

```bash
mongosh "mongodb://<admin>@localhost:27017/admin" --file scripts/create_readonly_user.js
```

Then in `ai-service/.env`:

```
AI_MONGO_URI=mongodb://stocksense_ai:<password>@localhost:27017/stocksense?authSource=admin&replicaSet=rs0
AI_REQUIRE_READONLY_DB=1
```

For quick local work without auth, keep `AI_MONGO_URI=mongodb://localhost:27017/stocksense?replicaSet=rs0`
and `AI_REQUIRE_READONLY_DB=0`; `/health` will say read-only cannot be enforced.

### 4. Shared secret and start

Put the same long random value (32+ characters) in `AI_SHARED_SECRET` in both `ai-service/.env` and
`backend/.env`, and set `AI_SERVICE_URL=http://localhost:8001` in `backend/.env`. Then:

```bash
cd ai-service
uvicorn app.main:app --port 8001
```

Check `http://localhost:8001/health`: `model_loaded`, `database.readonly` and `llm.reachable` / `llm.model_pulled`.
Then open the web app and press **Ask** (bottom right), or open **Insights** for forecasts and reorder suggestions.

If Ollama is not running the assistant still answers, using each template's plain sentence
(`answered_by: "template"`).

## Tests

```bash
cd ai-service
pytest
```

The tests need no MongoDB and no Ollama: they use `mongomock` with a small dataset and a scripted
`FakeLLM`. They cover template routing, numbers matching the data, shop and retailer scoping, cost hiding,
follow-up questions, the grounding fallback, an LLM that is down or picks an unknown template, the
service token (missing, wrong secret, expired, too long-lived, wrong audience), the read-only guard, and
the forecast and reorder endpoints. CI runs them in `.github/workflows/ai-service.yml`.

## Endpoints

All except `/health` and `/products` need `Authorization: Bearer <service token>` from Node
(`/predict` needs it once `AI_SHARED_SECRET` is set).

### `POST /chat`

```json
{"message": "How many Fleece Hoodies in M are at Gulberg shop?",
 "history": [{"role": "user", "text": "..."}, {"role": "assistant", "text": "...", "template": "stock_level", "params": {...}}]}
```

Response:

```json
{"reply": "Fleece Hoodie (M): 81 units in stock (Gulberg shop 81).",
 "template": "stock_level", "params": {"product_code": "FH-BS", "location_code": "GLB", "size": "M", "color": null, "days": null},
 "picked_by": "rule", "outcome": "ok", "data": {"total_units": 81, "by_location": [...]},
 "sources": [{"kind": "stock levels", "as_of": "..."}], "grounded": true, "answered_by": "qwen2.5:3b-instruct-q4_K_M",
 "trace": {"query": [{"collection": "variants", "op": "find", "filter": {...}}, ...], "ungrounded_numbers": [], "llm_ms": 2100, "total_ms": 2140}}
```

`outcome` is `ok`, `denied` (the role or shop is not allowed), `not_found` or `needs_clarification`.

### `GET /insights/forecast?product=FH-BS&location=GLB&days=28`

Expected units for one product (both shops when `location` is left out, only the user's own shop for
shop staff). Without `product`, the five products rising most and the three falling most.

How expected units are worked out: the model was trained on the Kaggle benchmark, whose volumes are far
above the seeded shops, so its forecast gives the *shape*. Expected units = units the shop actually sold in
the last 28 days × (forecast daily rate ÷ the model's own daily rate over its last 28 days). The trend
compares the forecast with the same dates last year.

### `GET /insights/reorder?location=GLB&days=28`

Variants where expected demand + minimum stock is more than the stock in the shop. Product demand is split
over its variants by each variant's share of the last 28 days' sales. `suggested_order` = expected demand +
minimum − stock.

### `GET /health`

```json
{"status": "ok", "model_loaded": true, "trained_at": "...", "history_end": "2026-12-13", "max_horizon_days": 350, "error": null,
 "database": {"readonly": true, "user": "stocksense_ai", "detail": "user can only read"},
 "llm": {"model": "qwen2.5:3b-instruct-q4_K_M", "reachable": true, "model_pulled": true}}
```

`status` is `degraded` and `error` says why when the model file is missing.

### `GET /products`

The 28 product codes the model knows, with name, category, gender and season.

### `POST /predict`

```json
{"product_code": "FH-BS", "location": "ALL", "start_date": "2026-12-14", "days": 28}
```

| Field | Default | Notes |
|---|---|---|
| `product_code` | required | A code from `/products`, such as `FH-BS` |
| `location` | `ALL` | `GLB` (Gulberg), `GRT` (Gujrat), or `ALL` for both shops added up |
| `start_date` | day after history ends | Must be after the history |
| `days` | 28 | 1 to 350, and the last day must be within 350 days of the history |
| `history` | built-in | Optional `[{"date": "2025-01-01", "units": 12}, ...]` for one shop, at least 716 consecutive days. The backend will send real sales here |

Response (shortened):

```json
{
  "product": {"code": "FH-BS", "name": "Fleece Hoodie", "category": "Knitwear", "gender": "men", "season": "winter"},
  "location": "ALL", "start_date": "2026-12-14", "end_date": "2027-01-03",
  "daily": [{"date": "2026-12-14", "units": 169.2}, ...],
  "weekly": [{"week_ending": "2026-12-20", "units": 1540.7}, ...],
  "total_units": 4630.1, "last_year_units": 4412.0,
  "change_vs_last_year_pct": 4.9, "trend": "flat",
  "model": {"type": "RandomForestRegressor", "trained_at": "..."}
}
```

`trend` is `up` or `down` when the forecast is at least 5% above or below the same
dates last year, otherwise `flat`. Bad input returns 422 with a reason in `detail`.
