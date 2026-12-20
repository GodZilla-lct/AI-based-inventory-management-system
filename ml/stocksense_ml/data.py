"""Download and prepare the Kaggle Store Item Demand Forecasting data."""
import hashlib
import urllib.request
from pathlib import Path

import pandas as pd

from .catalog import ITEM_TO_CODE, PRODUCT_BY_CODE, REBASE_DAYS, WINTER_SHIFT_DAYS

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "train.csv"
PROCESSED = ROOT / "data" / "processed" / "sales_daily.csv.gz"

# Kaggle needs a login, so we fetch the same train.csv from public GitHub mirrors.
# Both mirrors serve the identical file (checked by MD5 below).
MIRRORS = [
    "https://raw.githubusercontent.com/annawolfhans/StoreItemDemand/HEAD/train.csv",
    "https://raw.githubusercontent.com/callielunt/StoreItems/HEAD/train.csv",
]
MD5 = "9566c3963451137c2d7733f39fedb397"


def download(force: bool = False) -> Path:
    if RAW.exists() and not force and _md5(RAW) == MD5:
        return RAW
    RAW.parent.mkdir(parents=True, exist_ok=True)
    for url in MIRRORS:
        try:
            print(f"Downloading {url}")
            urllib.request.urlretrieve(url, RAW)
        except OSError as err:
            print(f"  failed: {err}")
            continue
        if _md5(RAW) == MD5:
            return RAW
        print("  checksum mismatch, trying next mirror")
    raise RuntimeError("Could not download train.csv. Put Kaggle's file at " + str(RAW))


def _md5(path: Path) -> str:
    h = hashlib.md5()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def prepare(raw: Path = RAW) -> pd.DataFrame:
    """Map Kaggle items onto the clothing catalogue and re-base dates.

    Returns columns date, product_code, store, units.
    """
    df = pd.read_csv(raw, parse_dates=["date"])
    df = df[df["item"].isin(ITEM_TO_CODE)].copy()
    df["product_code"] = df["item"].map(ITEM_TO_CODE)
    winter = df["product_code"].map(lambda c: PRODUCT_BY_CODE[c][4] == "winter")
    df.loc[winter, "date"] += pd.Timedelta(days=WINTER_SHIFT_DAYS)
    # Keep the window that every product covers, so all series end on the same day.
    start = df["date"].min() + pd.Timedelta(days=WINTER_SHIFT_DAYS)
    end = df.loc[~winter, "date"].max()
    df = df[(df["date"] >= start) & (df["date"] <= end)]
    df["date"] += pd.Timedelta(days=REBASE_DAYS)
    df = df.rename(columns={"sales": "units"})[["date", "product_code", "store", "units"]]
    return df.sort_values(["product_code", "store", "date"]).reset_index(drop=True)
