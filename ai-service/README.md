# ai-service: StockSense forecasts over HTTP

A FastAPI service that serves the random forest from `ml/`. It does not touch MongoDB.
The Node backend will call it in a later module.

## Run

```bash
cd ml && pip install -r requirements.txt && python train.py && cd ..
cd ai-service
pip install -r requirements.txt
uvicorn app.main:app --port 8001
```

Interactive docs: http://localhost:8001/docs. Tests: `pytest` from `ai-service/`.

## Endpoints

### `GET /health`

```json
{"status": "ok", "model_loaded": true, "trained_at": "2026-12-20T16:34:34+00:00",
 "history_end": "2026-12-13", "max_horizon_days": 350, "error": null}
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
