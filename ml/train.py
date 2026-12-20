"""Train the StockSense random forest and record its accuracy.

    python train.py            # download, prepare, evaluate, then fit on all data
    python train.py --quick    # fewer trees, for a fast check

Writes to ml/artifacts/: model.joblib, metrics.json, history.csv.gz, and
ml/reports/metrics.md for the FYP report.
"""
import argparse
import json
import time
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor

from stocksense_ml.catalog import PRODUCT_BY_CODE, STORE_TO_LOCATION
from stocksense_ml.data import PROCESSED, download, prepare
from stocksense_ml.features import FEATURES, HISTORY_DAYS, MAX_HORIZON, build_training_frame, rows_ready

ROOT = Path(__file__).resolve().parent
ARTIFACTS = ROOT / "artifacts"
REPORTS = ROOT / "reports"
HOLDOUT_DAYS = 182  # last 26 weeks are kept out of training


def metrics(y, p):
    y, p = np.asarray(y, float), np.asarray(p, float)
    err = p - y
    return {
        "mae": round(float(np.mean(np.abs(err))), 3),
        "rmse": round(float(np.sqrt(np.mean(err ** 2))), 3),
        "wape_pct": round(float(np.sum(np.abs(err)) / np.sum(y) * 100), 2),
        "mape_pct": round(float(np.mean(np.abs(err[y > 0]) / y[y > 0]) * 100), 2),
        "bias_pct": round(float(np.sum(err) / np.sum(y) * 100), 2),
        "r2": round(float(1 - np.sum(err ** 2) / np.sum((y - y.mean()) ** 2)), 4),
        "n": int(len(y)),
    }


def make_model(quick: bool) -> RandomForestRegressor:
    return RandomForestRegressor(
        n_estimators=30 if quick else 100,
        max_depth=16,
        min_samples_leaf=20,
        max_features=0.6,
        n_jobs=-1,
        random_state=42,
    )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--quick", action="store_true")
    args = ap.parse_args()

    df = prepare(download())
    PROCESSED.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(PROCESSED, index=False)
    frame = build_training_frame(df)
    cutoff = frame["date"].max() - pd.Timedelta(days=HOLDOUT_DAYS)
    train, test = frame[frame["date"] <= cutoff], frame[frame["date"] > cutoff]
    print(f"rows: train {len(train):,}  test {len(test):,}  cutoff {cutoff.date()}")

    t0 = time.time()
    model = make_model(args.quick).fit(rows_ready(train), train["units"])
    fit_seconds = round(time.time() - t0, 1)
    test = test.assign(pred=model.predict(rows_ready(test)))
    print(f"fit {fit_seconds}s")

    shops = test[test["store"].isin(STORE_TO_LOCATION)]
    weekly = (test.assign(week=test["date"].dt.to_period("W"))
              .groupby(["product_code", "store", "week"])[["units", "pred", "lag_364"]].sum())
    result = {
        "trained_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dataset": "Kaggle Store Item Demand Forecasting Challenge (train.csv), items 1-28 mapped to the clothing catalogue",
        "rows": {"train": len(train), "test": len(test)},
        "train_period": [str(train["date"].min().date()), str(cutoff.date())],
        "test_period": [str(test["date"].min().date()), str(test["date"].max().date())],
        "holdout_days": HOLDOUT_DAYS,
        "max_horizon_days": MAX_HORIZON,
        "fit_seconds": fit_seconds,
        "model": {k: v for k, v in model.get_params().items()
                  if k in ("n_estimators", "max_depth", "min_samples_leaf", "max_features")},
        "daily": {
            "random_forest": metrics(test["units"], test["pred"]),
            "baseline_same_day_last_year": metrics(test["units"], test["lag_364"]),
            "baseline_last_year_week_mean": metrics(test["units"], test["ly_mean_7"]),
        },
        "daily_two_shops": metrics(shops["units"], shops["pred"]),
        "weekly": {
            "random_forest": metrics(weekly["units"], weekly["pred"]),
            "baseline_same_week_last_year": metrics(weekly["units"], weekly["lag_364"]),
        },
        "by_category": {
            cat: metrics(g["units"], g["pred"])
            for cat, g in test.groupby(test["product_code"].map(lambda c: PRODUCT_BY_CODE[c][2]))
        },
        "by_season": {
            s: metrics(g["units"], g["pred"])
            for s, g in test.groupby(test["product_code"].map(lambda c: PRODUCT_BY_CODE[c][4]))
        },
        "feature_importance": dict(sorted(
            ((f, round(float(i), 4)) for f, i in zip(FEATURES, model.feature_importances_)),
            key=lambda kv: -kv[1])),
    }

    # Refit on every row, so the served model knows the latest six months too.
    final = make_model(args.quick).fit(rows_ready(frame), frame["units"])
    ARTIFACTS.mkdir(exist_ok=True)
    joblib.dump({"model": final, "features": FEATURES, "trained_at": result["trained_at"],
                 "data_end": str(frame["date"].max().date())},
                ARTIFACTS / "model.joblib", compress=3)
    shops_hist = df[df["store"].isin(STORE_TO_LOCATION)]
    shops_hist = shops_hist[shops_hist["date"] > df["date"].max() - pd.Timedelta(days=HISTORY_DAYS + 14)]
    shops_hist.assign(location=shops_hist["store"].map(STORE_TO_LOCATION)).drop(columns="store") \
        .to_csv(ARTIFACTS / "history.csv.gz", index=False)
    (ARTIFACTS / "metrics.json").write_text(json.dumps(result, indent=2))
    write_report(result)
    print(json.dumps(result["daily"], indent=2))
    print(json.dumps(result["weekly"], indent=2))


def write_report(r):
    def row(name, m):
        return f"| {name} | {m['mae']} | {m['rmse']} | {m['wape_pct']}% | {m['mape_pct']}% | {m['bias_pct']}% | {m['r2']} |"

    head = "| Model | MAE | RMSE | WAPE | MAPE | Bias | R² |\n|---|---|---|---|---|---|---|"
    d, w = r["daily"], r["weekly"]
    lines = [
        "# Sales forecast accuracy",
        "",
        f"Trained {r['trained_at']}. Test set: the last {r['holdout_days']} days "
        f"({r['test_period'][0]} to {r['test_period'][1]}), never seen in training. "
        f"{r['rows']['train']:,} training rows, {r['rows']['test']:,} test rows "
        "(28 products x 10 stores, one row per product, store and day).",
        "",
        "## Daily units per product per store",
        "",
        head,
        row("Random forest", d["random_forest"]),
        row("Baseline: same day last year", d["baseline_same_day_last_year"]),
        row("Baseline: last year's week average", d["baseline_last_year_week_mean"]),
        "",
        f"For the two app shops only (Gulberg and Gujrat), the random forest's daily WAPE is "
        f"{r['daily_two_shops']['wape_pct']}% and MAE {r['daily_two_shops']['mae']} units.",
        "",
        "## Weekly units per product per store",
        "",
        head,
        row("Random forest", w["random_forest"]),
        row("Baseline: same week last year", w["baseline_same_week_last_year"]),
        "",
        "## By category (daily)",
        "",
        head.replace("Model", "Category"),
        *[row(c, m) for c, m in r["by_category"].items()],
        "",
        "## By season (daily)",
        "",
        head.replace("Model", "Season"),
        *[row(c, m) for c, m in r["by_season"].items()],
        "",
        "## Feature importance",
        "",
        "| Feature | Importance |\n|---|---|",
        *[f"| {f} | {i} |" for f, i in r["feature_importance"].items()],
        "",
        "MAE and RMSE are in units. WAPE is total absolute error divided by total units sold, "
        "the main score for retail demand. MAPE skips days with zero sales. Bias above zero means "
        "the model over-forecasts.",
    ]
    REPORTS.mkdir(exist_ok=True)
    (REPORTS / "metrics.md").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
