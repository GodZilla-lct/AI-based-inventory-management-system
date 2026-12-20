# Sales forecast accuracy

Trained 2026-12-20T16:34:34+00:00. Test set: the last 182 days (2026-06-15 to 2026-12-13), never seen in training. 209,160 training rows, 50,960 test rows (28 products x 10 stores, one row per product, store and day).

## Daily units per product per store

| Model | MAE | RMSE | WAPE | MAPE | Bias | R² |
|---|---|---|---|---|---|---|
| Random forest | 6.606 | 8.586 | 10.63% | 13.11% | 2.42% | 0.9335 |
| Baseline: same day last year | 8.797 | 11.495 | 14.15% | 16.57% | -3.74% | 0.8808 |
| Baseline: last year's week average | 9.313 | 12.39 | 14.98% | 16.7% | -3.73% | 0.8615 |

For the two app shops only (Gulberg and Gujrat), the random forest's daily WAPE is 10.19% and MAE 6.935 units.

## Weekly units per product per store

| Model | MAE | RMSE | WAPE | MAPE | Bias | R² |
|---|---|---|---|---|---|---|
| Random forest | 21.143 | 27.542 | 4.86% | 5.61% | 2.42% | 0.9842 |
| Baseline: same week last year | 26.625 | 34.906 | 6.12% | 6.75% | -3.74% | 0.9746 |

## By category (daily)

| Category | MAE | RMSE | WAPE | MAPE | Bias | R² |
|---|---|---|---|---|---|---|
| Accessories | 5.231 | 6.883 | 12.32% | 16.25% | 2.37% | 0.9328 |
| Bottoms | 6.481 | 8.377 | 10.97% | 13.32% | 2.52% | 0.921 |
| Eastern | 7.416 | 9.564 | 9.88% | 11.49% | 2.29% | 0.9319 |
| Kids | 6.747 | 8.844 | 10.58% | 13.41% | 2.43% | 0.9403 |
| Knitwear | 7.554 | 9.542 | 9.86% | 11.05% | 2.57% | 0.8881 |
| Kurtas | 6.168 | 8.076 | 11.01% | 13.67% | 2.27% | 0.9339 |
| Outerwear | 6.892 | 8.768 | 10.01% | 11.27% | 2.23% | 0.8911 |
| Shirts | 5.331 | 6.646 | 13.87% | 15.67% | 3.29% | 0.7066 |
| Tops | 6.725 | 8.871 | 10.46% | 13.65% | 2.36% | 0.9526 |

## By season (daily)

| Season | MAE | RMSE | WAPE | MAPE | Bias | R² |
|---|---|---|---|---|---|---|
| all | 7.121 | 9.195 | 10.29% | 12.23% | 2.35% | 0.9253 |
| summer | 5.201 | 6.9 | 12.64% | 16.67% | 2.59% | 0.9499 |
| winter | 6.64 | 8.526 | 10.46% | 12.47% | 2.46% | 0.9164 |

## Feature importance

| Feature | Importance |
|---|---|
| lag_364 | 0.4871 |
| ly_mean_7 | 0.197 |
| ly_mean_28 | 0.1516 |
| lag_371 | 0.098 |
| lag_357 | 0.0377 |
| dow | 0.013 |
| level_91 | 0.0061 |
| is_weekend | 0.0029 |
| level_365 | 0.0021 |
| day | 0.0011 |
| dayofyear | 0.0009 |
| product | 0.0006 |
| week | 0.0006 |
| store | 0.0005 |
| category | 0.0003 |
| season | 0.0002 |
| month | 0.0002 |
| gender | 0.0001 |

MAE and RMSE are in units. WAPE is total absolute error divided by total units sold, the main score for retail demand. MAPE skips days with zero sales. Bias above zero means the model over-forecasts.
