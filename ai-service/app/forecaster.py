"""Loads the trained random forest and turns history into a forecast."""
import os
import sys
from datetime import date, timedelta
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

ML_DIR = Path(os.environ.get("ML_DIR", Path(__file__).resolve().parents[2] / "ml"))
sys.path.insert(0, str(ML_DIR))

from stocksense_ml.catalog import LOCATIONS, PRODUCT_BY_CODE  # noqa: E402
from stocksense_ml.data import ensure_history  # noqa: E402
from stocksense_ml.features import FEATURES, HISTORY_DAYS, MAX_HORIZON, build_features, rows_ready  # noqa: E402

ARTIFACTS = Path(os.environ.get("MODEL_DIR", ML_DIR / "artifacts"))
STORE_FOR_LOCATION = {"GLB": 1, "GRT": 2}
TREND_FLAT_PCT = 5.0


class ForecastError(ValueError):
    pass


class Forecaster:
    def __init__(self, artifacts: Path = ARTIFACTS):
        bundle = joblib.load(artifacts / "model.joblib")
        if bundle["features"] != FEATURES:
            raise RuntimeError("model.joblib was trained with different features; re-run ml/train.py")
        self.model = bundle["model"]
        self.trained_at = bundle["trained_at"]
        # Not in git (Kaggle data): ml/train.py writes it, or it is built here on first start.
        hist = pd.read_csv(ensure_history(artifacts / "history.csv.gz"), parse_dates=["date"])
        self.history = {key: g.set_index("date")["units"].asfreq("D")
                        for key, g in hist.groupby(["product_code", "location"])}
        self.data_end = hist["date"].max().date()
        self.product_codes = frozenset(code for code, _ in self.history)
        self._cache: dict = {}

    def cached_forecast(self, product_code: str, location: str, days: int) -> dict:
        """Forecast from the built-in history. The model and history never change while the
        service runs, so each (product, shop, days) is computed once."""
        # Start tomorrow when the history ends before today, so the dates line up with the calendar.
        start = max(self.data_end, date.today()) + timedelta(days=1)
        key = (product_code, location, days, start)
        if key not in self._cache:
            self._cache[key] = self.forecast(product_code, location, start, days)
        return self._cache[key]

    def recent_units(self, product_code: str, location: str, days: int) -> float:
        """Units in the model's own history over its last `days` days."""
        return float(self.history[(product_code, location)].iloc[-days:].sum())

    def forecast(self, product_code: str, location: str, start: date | None, days: int,
                 history: list[tuple[date, float]] | None = None) -> dict:
        if product_code not in PRODUCT_BY_CODE:
            raise ForecastError(f"unknown product_code {product_code}")
        locations = list(LOCATIONS) if location == "ALL" else [location]
        if history is not None and location == "ALL":
            raise ForecastError("history is for one shop: set location to GLB or GRT")

        per_location = {}
        for loc in locations:
            series = self._series(product_code, loc, history)
            hist_end = series.index.max().date()
            first = start or hist_end + timedelta(days=1)
            last = first + timedelta(days=days - 1)
            if first <= hist_end:
                raise ForecastError(f"start_date must be after the last day of history ({hist_end})")
            if (last - hist_end).days > MAX_HORIZON:
                raise ForecastError(f"can forecast at most {MAX_HORIZON} days past {hist_end}; "
                                    f"the request ends {(last - hist_end).days} days after it")
            full = series.reindex(pd.date_range(series.index.min(), last, freq="D"))
            feats = build_features(full, product_code, STORE_FOR_LOCATION[loc]).loc[str(first):str(last)]
            if feats.isna().any().any():
                raise ForecastError(f"need at least {HISTORY_DAYS} days of history without gaps")
            pred = np.clip(self.model.predict(rows_ready(feats)), 0, None)
            last_year = full.reindex(feats.index - pd.Timedelta(days=364)).to_numpy()
            per_location[loc] = (feats.index, pred, last_year)

        index = per_location[locations[0]][0]
        pred = sum(p for _, p, _ in per_location.values())
        last_year = sum(ly for _, _, ly in per_location.values())
        total, ly_total = float(pred.sum()), float(np.nansum(last_year))
        change = (total - ly_total) / ly_total * 100 if ly_total else None
        trend = "flat" if change is None or abs(change) < TREND_FLAT_PCT else ("up" if change > 0 else "down")

        weeks = pd.Series(pred, index=index).resample("W-SUN").sum()
        _, name, category, gender, season = PRODUCT_BY_CODE[product_code]
        return {
            "product": {"code": product_code, "name": name, "category": category,
                        "gender": gender, "season": season},
            "location": location,
            "start_date": str(index[0].date()),
            "end_date": str(index[-1].date()),
            "daily": [{"date": str(d.date()), "units": round(float(u), 1)} for d, u in zip(index, pred)],
            "weekly": [{"week_ending": str(d.date()), "units": round(float(u), 1)} for d, u in weeks.items()],
            "total_units": round(total, 1),
            "last_year_units": round(ly_total, 1),
            "change_vs_last_year_pct": None if change is None else round(change, 1),
            "trend": trend,
            "model": {"type": "RandomForestRegressor", "trained_at": self.trained_at},
        }

    def _series(self, product_code: str, location: str, history) -> pd.Series:
        if history is None:
            return self.history[(product_code, location)]
        s = pd.Series({pd.Timestamp(d): float(u) for d, u in history}).sort_index()
        if s.index.duplicated().any():
            raise ForecastError("history has duplicate dates")
        s = s.asfreq("D")
        if len(s) < HISTORY_DAYS or s.isna().any():
            raise ForecastError(f"history needs at least {HISTORY_DAYS} consecutive days with no gaps "
                                "(send 0 for days with no sales)")
        return s
