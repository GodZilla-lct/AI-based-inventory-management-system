"""Feature builder shared by training (ml/train.py) and serving (ai-service).

Every lag feature looks at least MIN_LAG days back, so the model can forecast up
to MAX_HORIZON days past the last known sale without feeding its own
predictions back in.
"""
import numpy as np
import pandas as pd

from .catalog import CATEGORIES, GENDERS, PRODUCT_BY_CODE, PRODUCTS, SEASONS

MIN_LAG = 351
MAX_HORIZON = 350  # days past the last day of history
HISTORY_DAYS = 716  # days of history needed for the longest window

PRODUCT_INDEX = {p[0]: i for i, p in enumerate(PRODUCTS)}

FEATURES = [
    "product", "category", "gender", "season", "store",
    "dow", "is_weekend", "day", "month", "week", "dayofyear",
    "lag_364", "lag_371", "lag_357",
    "ly_mean_7", "ly_mean_28", "level_91", "level_365",
]


def series_features(sales: pd.Series) -> pd.DataFrame:
    """Lag features for one product at one store.

    `sales` is a daily series indexed by date with no gaps. Future dates are NaN.
    """
    s = sales.astype(float)
    out = pd.DataFrame(index=s.index)
    out["lag_357"] = s.shift(357)
    out["lag_364"] = s.shift(364)
    out["lag_371"] = s.shift(371)
    # Same week and same four weeks last year, centred on the matching weekday.
    out["ly_mean_7"] = s.shift(361).rolling(7).mean()
    out["ly_mean_28"] = s.shift(MIN_LAG).rolling(27).mean()
    # Sales level in the most recent quarter and year we are allowed to see.
    out["level_91"] = s.shift(MIN_LAG).rolling(91).mean()
    out["level_365"] = s.shift(MIN_LAG).rolling(365).mean()
    return out


def static_features(index: pd.DatetimeIndex, product_code: str, store: int) -> pd.DataFrame:
    _, _, category, gender, season = PRODUCT_BY_CODE[product_code]
    out = pd.DataFrame(index=index)
    out["product"] = PRODUCT_INDEX[product_code]
    out["category"] = CATEGORIES.index(category)
    out["gender"] = GENDERS.index(gender)
    out["season"] = SEASONS.index(season)
    out["store"] = store
    out["dow"] = index.dayofweek
    out["is_weekend"] = (index.dayofweek >= 5).astype(int)
    out["day"] = index.day
    out["month"] = index.month
    out["week"] = index.isocalendar().week.astype(int).to_numpy()
    out["dayofyear"] = index.dayofyear
    return out


def build_features(sales: pd.Series, product_code: str, store: int) -> pd.DataFrame:
    feats = static_features(sales.index, product_code, store).join(series_features(sales))
    return feats[FEATURES]


def build_training_frame(df: pd.DataFrame) -> pd.DataFrame:
    """df has columns date, product_code, store, units. Returns features plus target."""
    parts = []
    for (code, store), g in df.groupby(["product_code", "store"], sort=False):
        s = g.set_index("date")["units"].asfreq("D")
        f = build_features(s, code, int(store))
        f["units"] = s
        f["product_code"] = code
        parts.append(f.dropna(subset=FEATURES))
    out = pd.concat(parts)
    out.index.name = "date"
    return out.reset_index()


def rows_ready(frame: pd.DataFrame) -> np.ndarray:
    return frame[FEATURES].to_numpy(dtype=np.float32)
