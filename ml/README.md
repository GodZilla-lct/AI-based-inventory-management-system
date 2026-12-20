# ml: sales forecasting model

A scikit-learn random forest that predicts daily units sold per product per shop,
up to 350 days ahead. `ai-service/` serves it over HTTP.

## Run

```bash
cd ml
pip install -r requirements.txt
python train.py          # about 1 minute on 4 cores; --quick for a faster check
```

This downloads the data (about 17 MB), trains, and writes:

| File | What it is | In git |
|---|---|---|
| `artifacts/model.joblib` | The trained model (about 27 MB) | No, re-run `train.py` |
| `artifacts/history.csv.gz` | Last two years of sales for the two shops, used by the service | No, it is competition data (see below) |
| `artifacts/metrics.json` | Every accuracy number, as JSON | Yes |
| `reports/metrics.md` | The same numbers as tables for the FYP report | Yes |

## Dataset

[Kaggle: Store Item Demand Forecasting Challenge](https://www.kaggle.com/competitions/demand-forecasting-kernels-only/data),
`train.csv`: 913,000 rows of daily sales for 50 items in 10 stores, 2013 to 2017,
with columns `date, store, item, sales`.

Getting the file: if you have accepted the competition rules on Kaggle, download
`train.csv` from the Data tab and put it at `ml/data/raw/train.csv`. `train.py`
uses it as is when its MD5 matches. If the file is not there, `stocksense_ml/data.py`
fetches the same file from two public GitHub mirrors and checks the MD5.

Kaggle's competition rules do not allow sharing the data again, so nothing built
from it is committed: `data/raw/`, `data/processed/` and `artifacts/history.csv.gz`
are in `.gitignore`. `train.py` writes `history.csv.gz` on every run, and
ai-service builds it on first start if it is missing (downloading the data if needed).
Only summary numbers (`metrics.json`, `reports/metrics.md`) are in git.

How it is mapped onto the StockSense clothing catalogue (`stocksense_ml/catalog.py`):

- Items 1 to 28 become the 28 products in `backend/seed/seed.js`, in the same order. Items 29 to 50 are not used.
- Stores 1 and 2 become the Gulberg and Gujrat shops. Stores 3 to 10 stay in training as extra history.
- Every Kaggle item peaks in July. Winter products (hoodies, jackets, shawls, sweaters) are shifted by 26 weeks so they peak in January.
- Dates are moved forward by 467 whole weeks so the data ends on 13 Dec 2026, keeping each day of the week.
- Only the window every product covers is kept: 14 Jun 2022 to 13 Dec 2026 (460,320 rows).

This is a public benchmark mapped onto the catalogue, not the brand's own sales.
Once the app has a year or two of real sales, retrain on those.

## Model

Features (`stocksense_ml/features.py`):

- Product, category, gender, season and store.
- Calendar: day of week, weekend flag, day of month, month, ISO week, day of year.
- Last year's sales: same day (364 days back), a week either side, last year's same week and four-week averages.
- Sales level: average of the latest 91 and 365 days that are at least 351 days old.

Every lag is at least 351 days old, so one model can forecast up to 350 days ahead
without feeding its own predictions back in.

`RandomForestRegressor(n_estimators=100, max_depth=16, min_samples_leaf=20, max_features=0.6)`.

## Accuracy

Trained on 14 Jun 2022 to 14 Jun 2026, tested on the last 26 weeks (15 Jun to 13 Dec 2026),
which the model never saw. Full tables, by category and season, are in [reports/metrics.md](reports/metrics.md).

| Daily units per product per store | MAE | RMSE | WAPE | R² |
|---|---|---|---|---|
| Random forest | 6.61 | 8.59 | 10.6% | 0.934 |
| Baseline: same day last year | 8.80 | 11.50 | 14.2% | 0.881 |

| Weekly units per product per store | MAE | WAPE | R² |
|---|---|---|---|
| Random forest | 21.1 | 4.9% | 0.984 |
| Baseline: same week last year | 26.6 | 6.1% | 0.975 |

The forest cuts the error of the "same as last year" baseline by about a quarter.
It over-forecasts by about 2.4% on the test period. After training, the model is
fitted again on all the data, so the served model knows the latest six months.
