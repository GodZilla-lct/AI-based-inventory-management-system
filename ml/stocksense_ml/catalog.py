"""Mapping from the Kaggle dataset onto the StockSense clothing catalogue.

The Kaggle "Store Item Demand Forecasting Challenge" data has 50 anonymous items
sold in 10 stores. We map items 1-28 onto the 28 products in
backend/seed/seed.js (same order), and stores 1 and 2 onto the two shops.
The other 8 stores stay in training as extra history, so the model sees more
examples of each product's demand pattern.

Seasonality: every Kaggle item peaks in July. That suits summer and all-season
clothing, but not winter clothing, so winter products are shifted by 26 weeks
(182 days). That moves their peak to January and keeps the day of the week.
"""

# code, name, category, gender, seasonality (matches backend/seed/seed.js CATALOG)
PRODUCTS = [
    ("LK-PR", "Lawn Kurta, Printed", "Kurtas", "women", "summer"),
    ("EK-EM", "Embroidered Kurta", "Kurtas", "women", "all"),
    ("KS-WN", "Khaddar Shirt", "Kurtas", "women", "winter"),
    ("CT-WM", "Cotton Trousers", "Bottoms", "women", "all"),
    ("LD-PL", "Linen Dupatta", "Accessories", "women", "summer"),
    ("PS-WN", "Pashmina Shawl", "Accessories", "women", "winter"),
    ("CK-KN", "Knit Cardigan", "Knitwear", "women", "winter"),
    ("SK-PR", "Silk Kurti", "Kurtas", "women", "all"),
    ("DJ-WM", "Women Denim Jeans", "Bottoms", "women", "all"),
    ("PJ-WM", "Women Puffer Jacket", "Outerwear", "women", "winter"),
    ("DJ-CL", "Denim Jacket", "Outerwear", "men", "winter"),
    ("FH-BS", "Fleece Hoodie", "Knitwear", "men", "winter"),
    ("CP-PK", "Cotton Polo", "Tops", "men", "all"),
    ("CT-SL", "Chino Trousers", "Bottoms", "men", "all"),
    ("KM-WS", "Kameez Shalwar", "Eastern", "men", "all"),
    ("GT-BS", "Graphic Tee", "Tops", "men", "summer"),
    ("OS-SL", "Oxford Shirt", "Shirts", "men", "all"),
    ("WS-CN", "Wool Sweater", "Knitwear", "men", "winter"),
    ("WC-ET", "Waistcoat", "Eastern", "men", "all"),
    ("BJ-NY", "Bomber Jacket", "Outerwear", "men", "winter"),
    ("TP-AC", "Track Pants", "Bottoms", "men", "all"),
    ("CS-SM", "Cargo Shorts", "Bottoms", "men", "summer"),
    ("KT-PR", "Kids Printed Tee", "Kids", "kids", "summer"),
    ("KH-FL", "Kids Hoodie", "Kids", "kids", "winter"),
    ("KJ-DN", "Kids Jeans", "Kids", "kids", "all"),
    ("KK-ST", "Kids Kurta Set", "Kids", "kids", "all"),
    ("KV-PF", "Kids Puffer Vest", "Kids", "kids", "winter"),
    ("KP-CT", "Kids Pajama Set", "Kids", "kids", "all"),
]

# Kaggle store id -> StockSense location code. Unlisted stores are training-only.
STORE_TO_LOCATION = {1: "GLB", 2: "GRT"}
LOCATIONS = {"GLB": "Gulberg shop", "GRT": "Gujrat shop"}

WINTER_SHIFT_DAYS = 182  # 26 weeks
# Move the calendar so the data ends on Sunday 2026-12-13 (467 whole weeks, weekdays kept).
REBASE_DAYS = 3269

CATEGORIES = sorted({p[2] for p in PRODUCTS})
GENDERS = ["kids", "men", "women"]
SEASONS = ["all", "summer", "winter"]

PRODUCT_BY_CODE = {p[0]: p for p in PRODUCTS}
ITEM_TO_CODE = {i + 1: p[0] for i, p in enumerate(PRODUCTS)}
