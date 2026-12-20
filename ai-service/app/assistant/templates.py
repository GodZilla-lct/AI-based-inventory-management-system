"""The fixed, read-only query templates the assistant can run.

The language model never writes a query. It only picks one of these templates by name; the
template builds the Mongo filter itself from values that were matched against the catalogue,
narrows it to what the user's role may see, and runs it through ReadOnlyDB.

Each template returns a Result: the data the model may talk about, the exact query that ran
(for the log), and a plain sentence used when the model is offline or its answer fails the
grounding check.
"""
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Callable

from bson import ObjectId

from ..db import ReadOnlyDB
from .catalog import Catalog, Entities

SHOP_CODES = ("GLB", "GRT")  # the shops the forecast model was trained for


@dataclass
class Result:
    template: str
    outcome: str  # ok | not_found | denied | needs_clarification
    data: dict = field(default_factory=dict)
    query: list = field(default_factory=list)   # [{"collection", "op", "filter"|"pipeline"}]
    summary: str = ""
    sources: list = field(default_factory=list)


@dataclass
class Ctx:
    db: ReadOnlyDB
    catalog: Catalog
    scope: "object"  # security.Scope
    forecaster: "object | None" = None
    now: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


@dataclass(frozen=True)
class Template:
    name: str
    description: str
    perm: str | tuple[str, ...]
    run: Callable[[Ctx, Entities], Result]

    def allowed(self, scope) -> bool:
        perms = (self.perm,) if isinstance(self.perm, str) else self.perm
        return any(scope.can(p) for p in perms)


def rupees(paisa) -> float:
    return round((paisa or 0) / 100, 2)


def _source(kind: str, ctx: Ctx) -> dict:
    return {"kind": kind, "as_of": ctx.now.isoformat(timespec="seconds")}


def _oid(x):
    return x if isinstance(x, ObjectId) else ObjectId(str(x))


def _scoped_locations(ctx: Ctx, ents: Entities, template: str) -> tuple[list | None, Result | None]:
    """Location ids to filter on (None = every location), or a denial."""
    scope = ctx.scope
    if ents.location:
        if not scope.all_locations and str(ents.location["_id"]) not in scope.location_ids:
            return None, Result(template, "denied", summary="You can only see data for your own shop.",
                                data={"location": ents.location["name"]})
        return [ents.location["_id"]], None
    if scope.all_locations:
        return None, None
    return [_oid(x) for x in scope.location_ids], None


def _loc_name(ctx: Ctx, loc_id) -> str:
    l = next((l for l in ctx.catalog.locations if l["_id"] == loc_id), None)
    return l["name"] if l else str(loc_id)


def _need_product(name: str, ents: Entities) -> Result | None:
    if ents.product:
        return None
    return Result(name, "needs_clarification",
                  summary="Which product do you mean? You can use its name or code, for example Fleece Hoodie or FH-BS.")


def _sale_match(ctx: Ctx, loc_ids, since: datetime) -> dict:
    match = {"status": "completed", "createdAt": {"$gte": since}}
    if loc_ids is not None:
        match["locationId"] = {"$in": loc_ids}
    if ctx.scope.data == "own_retailer":
        match["retailerId"] = _oid(ctx.scope.retailer_id) if ctx.scope.retailer_id else None
    return match


# --- templates -------------------------------------------------------------------------

def stock_level(ctx: Ctx, ents: Entities) -> Result:
    if (r := _need_product("stock_level", ents)):
        return r
    loc_ids, denied = _scoped_locations(ctx, ents, "stock_level")
    if denied:
        return denied
    vfilter = {"productId": ents.product["_id"], "status": "active"}
    if ents.size:
        vfilter["size"] = ents.size
    if ents.color:
        vfilter["color"] = ents.color
    variants = ctx.db.find("variants", vfilter, {"sku": 1, "size": 1, "color": 1, "minStock": 1})
    query = [{"collection": "variants", "op": "find", "filter": vfilter}]
    if not variants:
        return Result("stock_level", "not_found", query=query,
                      data={"product": ents.product["name"], "size": ents.size, "color": ents.color},
                      summary=f"{ents.product['name']} has no variant in {' / '.join(x for x in (ents.size, ents.color) if x)}.")
    match = {"variantId": {"$in": [v["_id"] for v in variants]}}
    if loc_ids is not None:
        match["locationId"] = {"$in": loc_ids}
    pipeline = [{"$match": match},
                {"$group": {"_id": "$locationId", "quantity": {"$sum": "$quantity"}, "reserved": {"$sum": "$reserved"}}},
                {"$sort": {"quantity": -1}}]
    rows = ctx.db.aggregate("stock_levels", pipeline)
    query.append({"collection": "stock_levels", "op": "aggregate", "pipeline": pipeline})
    by_loc = [{"location": _loc_name(ctx, r["_id"]), "units": int(r["quantity"])} for r in rows]
    total = sum(r["units"] for r in by_loc)
    label = ents.product["name"] + (f" ({' / '.join(x for x in (ents.size, ents.color) if x)})" if ents.size or ents.color else "")
    parts = ", ".join(f"{r['location']} {r['units']}" for r in by_loc) or "none anywhere you can see"
    return Result("stock_level", "ok", query=query, sources=[_source("stock levels", ctx)],
                  data={"product": label, "code": ents.product["code"], "variants_counted": len(variants),
                        "by_location": by_loc, "total_units": total},
                  summary=f"{label}: {total} units in stock ({parts}).")


def low_stock(ctx: Ctx, ents: Entities) -> Result:
    loc_ids, denied = _scoped_locations(ctx, ents, "low_stock")
    if denied:
        return denied
    match = {} if loc_ids is None else {"locationId": {"$in": loc_ids}}
    if ents.product:
        match["productId"] = ents.product["_id"]
    pipeline = [{"$match": match},
                {"$lookup": {"from": "variants", "localField": "variantId", "foreignField": "_id", "as": "v"}},
                {"$unwind": "$v"},
                {"$match": {"v.status": "active", "$expr": {"$lte": ["$quantity", "$v.minStock"]}}},
                {"$sort": {"quantity": 1}}]
    rows = ctx.db.aggregate("stock_levels", pipeline)
    items = [{"sku": r["v"]["sku"], "location": _loc_name(ctx, r["locationId"]), "units": int(r["quantity"]),
              "minimum": int(r["v"].get("minStock", 0))} for r in rows]
    shown = items[:10]
    text = "; ".join(f"{i['sku']} at {i['location']} has {i['units']} (minimum {i['minimum']})" for i in shown)
    return Result("low_stock", "ok", query=[{"collection": "stock_levels", "op": "aggregate", "pipeline": pipeline}],
                  sources=[_source("stock levels", ctx)],
                  data={"count": len(items), "items": shown, "more": max(0, len(items) - len(shown))},
                  summary=(f"{len(items)} variants are at or below their minimum stock. {text}."
                           if items else "Nothing is at or below its minimum stock."))


def sales_summary(ctx: Ctx, ents: Entities) -> Result:
    loc_ids, denied = _scoped_locations(ctx, ents, "sales_summary")
    if denied:
        return denied
    days = ents.days or 30
    since = ctx.now - timedelta(days=days)
    match = _sale_match(ctx, loc_ids, since)
    if ents.product:
        pipeline = [{"$match": {**match, "lineItems.productId": ents.product["_id"]}}, {"$unwind": "$lineItems"},
                    {"$match": {"lineItems.productId": ents.product["_id"]}},
                    {"$group": {"_id": None, "orders": {"$addToSet": "$_id"}, "units": {"$sum": "$lineItems.quantity"},
                                "revenue": {"$sum": "$lineItems.lineTotal"}}},
                    {"$project": {"orders": {"$size": "$orders"}, "units": 1, "revenue": 1}}]
    else:
        pipeline = [{"$match": match},
                    {"$group": {"_id": None, "orders": {"$sum": 1}, "units": {"$sum": "$itemCount"},
                                "revenue": {"$sum": "$total"}}}]
    row = (ctx.db.aggregate("sales", pipeline) or [{"orders": 0, "units": 0, "revenue": 0}])[0]
    where = ents.location["name"] if ents.location else ("all shops and retailers" if ctx.scope.all_locations else "your shop")
    what = ents.product["name"] if ents.product else "all products"
    data = {"period_days": days, "from": since.date().isoformat(), "to": ctx.now.date().isoformat(), "where": where,
            "product": what, "orders": int(row["orders"]), "units": int(row["units"] or 0),
            "revenue_pkr": rupees(row["revenue"])}
    return Result("sales_summary", "ok", query=[{"collection": "sales", "op": "aggregate", "pipeline": pipeline}],
                  sources=[_source("sales", ctx)], data=data,
                  summary=(f"In the last {days} days ({where}, {what}): {data['orders']} sales, {data['units']} units, "
                           f"Rs {data['revenue_pkr']:,.0f}."))


def top_products(ctx: Ctx, ents: Entities) -> Result:
    loc_ids, denied = _scoped_locations(ctx, ents, "top_products")
    if denied:
        return denied
    days = ents.days or 30
    since = ctx.now - timedelta(days=days)
    pipeline = [{"$match": _sale_match(ctx, loc_ids, since)}, {"$unwind": "$lineItems"},
                {"$group": {"_id": "$lineItems.productId", "units": {"$sum": "$lineItems.quantity"},
                            "revenue": {"$sum": "$lineItems.lineTotal"}}},
                {"$sort": {"units": -1}}, {"$limit": 5},
                {"$lookup": {"from": "products", "localField": "_id", "foreignField": "_id", "as": "p"}},
                {"$unwind": "$p"}]
    rows = ctx.db.aggregate("sales", pipeline)
    items = [{"rank": i + 1, "product": r["p"]["name"], "code": r["p"]["code"], "units": int(r["units"]),
              "revenue_pkr": rupees(r["revenue"])} for i, r in enumerate(rows)]
    text = ", ".join(f"{i['product']} ({i['units']} units)" for i in items)
    return Result("top_products", "ok", query=[{"collection": "sales", "op": "aggregate", "pipeline": pipeline}],
                  sources=[_source("sales", ctx)], data={"period_days": days, "top": items},
                  summary=f"Best sellers in the last {days} days: {text}." if items else f"No sales in the last {days} days.")


def product_info(ctx: Ctx, ents: Entities) -> Result:
    if (r := _need_product("product_info", ents)):
        return r
    proj = {"sku": 1, "size": 1, "color": 1, "sellingPrice": 1, "wholesalePrice": 1}
    if ctx.scope.can("product:view_cost"):
        proj["costPrice"] = 1  # cost price only for roles that may see it (ABAC)
    vfilter = {"productId": ents.product["_id"], "status": "active"}
    variants = ctx.db.find("variants", vfilter, proj)
    prices = sorted({v["sellingPrice"] for v in variants})
    data = {"product": ents.product["name"], "code": ents.product["code"], "variants": len(variants),
            "sizes": sorted({v["size"] for v in variants}), "colours": sorted({v["color"] for v in variants}),
            "selling_price_pkr": [rupees(prices[0]), rupees(prices[-1])] if prices else None}
    if ctx.scope.data != "own_retailer" and variants:
        w = sorted({v["wholesalePrice"] for v in variants})
        data["wholesale_price_pkr"] = [rupees(w[0]), rupees(w[-1])]
    if "costPrice" in proj and variants:
        c = sorted({v["costPrice"] for v in variants})
        data["cost_price_pkr"] = [rupees(c[0]), rupees(c[-1])]
    price = (f"Rs {data['selling_price_pkr'][0]:,.0f}" if prices and prices[0] == prices[-1]
             else f"Rs {data['selling_price_pkr'][0]:,.0f} to {data['selling_price_pkr'][1]:,.0f}" if prices else "no price")
    return Result("product_info", "ok", query=[{"collection": "variants", "op": "find", "filter": vfilter}],
                  sources=[_source("catalogue", ctx)], data=data,
                  summary=(f"{data['product']} ({data['code']}) sells for {price}, in {len(data['sizes'])} sizes "
                           f"({', '.join(data['sizes'])}) and {len(data['colours'])} colours."))


def retailer_balances(ctx: Ctx, ents: Entities) -> Result:
    if ctx.scope.data == "own_retailer":
        flt = {"_id": _oid(ctx.scope.retailer_id)} if ctx.scope.retailer_id else {"_id": None}
    else:
        flt = {"status": "active", "balance": {"$gt": 0}}
    rows = ctx.db.find("retailers", flt, {"name": 1, "balance": 1, "creditLimit": 1, "creditTermsDays": 1},
                       sort=[("balance", -1)], limit=10)
    items = [{"retailer": r["name"], "owes_pkr": rupees(r.get("balance")), "credit_limit_pkr": rupees(r.get("creditLimit"))}
             for r in rows]
    total = round(sum(i["owes_pkr"] for i in items), 2)
    text = ", ".join(f"{i['retailer']} Rs {i['owes_pkr']:,.0f}" for i in items)
    return Result("retailer_balances", "ok", query=[{"collection": "retailers", "op": "find", "filter": flt}],
                  sources=[_source("retailer balances", ctx)], data={"retailers": items, "total_owed_pkr": total},
                  summary=f"Outstanding balances: {text}." if items else "No retailer owes anything right now.")


# --- forecasts --------------------------------------------------------------------------

def _shop_codes(ctx: Ctx, ents: Entities) -> tuple[list[str], Result | None]:
    if ents.location and ents.location["code"] not in SHOP_CODES:
        return [], Result("sales_forecast", "not_found",
                          summary="Forecasts are for the two shops (Gulberg and Gujrat), not the warehouse.")
    loc_ids, denied = _scoped_locations(ctx, ents, "sales_forecast")
    if denied:
        return [], denied
    if loc_ids is None:
        return list(SHOP_CODES), None
    codes = [l["code"] for l in ctx.catalog.locations if l["_id"] in loc_ids and l["code"] in SHOP_CODES]
    return codes, None


def demand_forecast(ctx: Ctx, product: dict, codes: list[str], days: int) -> dict:
    """Random forest forecast for one product, scaled to this business's real sales volume.

    The model was trained on the Kaggle benchmark, whose volumes are far higher than the seeded
    shops. So the model gives the *shape* (growth vs. its own last 28 days, and vs. last year),
    and expected units = units actually sold in the last 28 days x that growth.
    """
    f = ctx.forecaster
    model = [f.cached_forecast(product["code"], c, days) for c in codes]
    model_total = sum(m["total_units"] for m in model)
    model_recent = sum(f.recent_units(product["code"], c, 28) for c in codes)
    ly = sum(m["last_year_units"] for m in model)
    growth = (model_total / days) / (model_recent / 28) if model_recent else 1.0
    loc_ids = [l["_id"] for l in ctx.catalog.locations if l["code"] in codes]
    since = ctx.now - timedelta(days=28)
    pipeline = [{"$match": {"status": "completed", "createdAt": {"$gte": since}, "locationId": {"$in": loc_ids},
                            "lineItems.productId": product["_id"]}},
                {"$unwind": "$lineItems"}, {"$match": {"lineItems.productId": product["_id"]}},
                {"$group": {"_id": None, "units": {"$sum": "$lineItems.quantity"}}}]
    actual = (ctx.db.aggregate("sales", pipeline) or [{"units": 0}])[0]["units"]
    expected = round(actual / 28 * days * growth)
    weekly_scale = (actual / 28) / (model_recent / 28) if model_recent else 0
    weeks = {}
    for m in model:
        for w in m["weekly"]:
            weeks[w["week_ending"]] = weeks.get(w["week_ending"], 0) + w["units"] * weekly_scale
    change = round((model_total - ly) / ly * 100, 1) if ly else None
    return {
        "product": product["name"], "code": product["code"], "shops": codes, "days": days,
        "start_date": model[0]["start_date"], "end_date": model[0]["end_date"],
        "sold_last_28_days": int(actual), "expected_units": int(expected),
        "growth_vs_last_28_days_pct": round((growth - 1) * 100, 1),
        "change_vs_same_dates_last_year_pct": change,
        "trend": "flat" if change is None or abs(change) < 5 else ("up" if change > 0 else "down"),
        "weekly_expected_units": [{"week_ending": k, "units": round(v, 1)} for k, v in sorted(weeks.items())],
        "_pipeline": pipeline,
    }


def sales_forecast(ctx: Ctx, ents: Entities) -> Result:
    if ctx.forecaster is None:
        return Result("sales_forecast", "not_found", summary="The forecast model is not loaded. Run python ml/train.py.")
    codes, err = _shop_codes(ctx, ents)
    if err:
        return err
    if not codes:
        return Result("sales_forecast", "denied", summary="Forecasts are only for shop staff of Gulberg or Gujrat.")
    days = min(ents.days or 28, 90)
    known = [p for p in ctx.catalog.products if p["code"] in ctx.forecaster.product_codes]
    if ents.product:
        if ents.product["code"] not in ctx.forecaster.product_codes:
            return Result("sales_forecast", "not_found", summary=f"There is no forecast for {ents.product['name']} yet.")
        fc = demand_forecast(ctx, ents.product, codes, days)
        pipeline = fc.pop("_pipeline")
        s = (f"Over the next {days} days ({fc['start_date']} to {fc['end_date']}) {fc['product']} is expected to sell "
             f"about {fc['expected_units']} units, against {fc['sold_last_28_days']} sold in the last 28 days. "
             f"Trend vs. the same dates last year: {fc['trend']}"
             + (f" ({fc['change_vs_same_dates_last_year_pct']:+}%)." if fc["change_vs_same_dates_last_year_pct"] is not None else "."))
        return Result("sales_forecast", "ok", data=fc, summary=s,
                      query=[{"collection": "model", "op": "predict", "filter": {"product_code": fc["code"], "shops": codes, "days": days}},
                             {"collection": "sales", "op": "aggregate", "pipeline": pipeline}],
                      sources=[_source("random forest forecast", ctx), _source("sales", ctx)])
    rows = []
    for p in known:
        fc = demand_forecast(ctx, p, codes, days)
        fc.pop("_pipeline")
        rows.append({k: fc[k] for k in ("product", "code", "expected_units", "sold_last_28_days",
                                        "growth_vs_last_28_days_pct", "trend")})
    rising = sorted(rows, key=lambda r: r["growth_vs_last_28_days_pct"], reverse=True)[:5]
    falling = sorted(rows, key=lambda r: r["growth_vs_last_28_days_pct"])[:3]
    s = (f"Next {days} days, rising most: " + ", ".join(f"{r['product']} ({r['growth_vs_last_28_days_pct']:+}%)" for r in rising)
         + ". Falling most: " + ", ".join(f"{r['product']} ({r['growth_vs_last_28_days_pct']:+}%)" for r in falling) + ".")
    return Result("sales_forecast", "ok", data={"days": days, "shops": codes, "rising": rising, "falling": falling},
                  summary=s, query=[{"collection": "model", "op": "predict", "filter": {"products": len(rows), "shops": codes, "days": days}}],
                  sources=[_source("random forest forecast", ctx)])


def reorder_suggestions(ctx: Ctx, ents: Entities) -> Result:
    """Variants whose shop stock will not cover forecast demand plus their minimum stock.

    Product demand comes from demand_forecast(); it is split over the product's variants by each
    variant's share of the product's sales in the last 28 days.
    """
    if ctx.forecaster is None:
        return Result("reorder_suggestions", "not_found", summary="The forecast model is not loaded. Run python ml/train.py.")
    codes, err = _shop_codes(ctx, ents)
    if err:
        err.template = "reorder_suggestions"
        return err
    days = min(ents.days or 28, 90)
    products = [ents.product] if ents.product else [p for p in ctx.catalog.products
                                                    if p["code"] in ctx.forecaster.product_codes and p.get("status") == "active"]
    products = [p for p in products if p["code"] in ctx.forecaster.product_codes]
    by_id = {p["_id"]: p for p in products}
    loc_ids = [l["_id"] for l in ctx.catalog.locations if l["code"] in codes]
    stock_pipeline = [{"$match": {"locationId": {"$in": loc_ids}, "productId": {"$in": list(by_id)}}},
                      {"$lookup": {"from": "variants", "localField": "variantId", "foreignField": "_id", "as": "v"}},
                      {"$unwind": "$v"}, {"$match": {"v.status": "active"}},
                      {"$group": {"_id": "$variantId", "productId": {"$first": "$productId"}, "sku": {"$first": "$v.sku"},
                                  "units": {"$sum": "$quantity"}, "minimum": {"$sum": "$v.minStock"}}}]
    sales_pipeline = [{"$match": {"status": "completed", "createdAt": {"$gte": ctx.now - timedelta(days=28)},
                                  "locationId": {"$in": loc_ids}}},
                      {"$unwind": "$lineItems"}, {"$match": {"lineItems.productId": {"$in": list(by_id)}}},
                      {"$group": {"_id": "$lineItems.variantId", "units": {"$sum": "$lineItems.quantity"}}}]
    stock = ctx.db.aggregate("stock_levels", stock_pipeline)
    sold = {r["_id"]: r["units"] for r in ctx.db.aggregate("sales", sales_pipeline)}
    sold_by_product: dict = {}
    for v in stock:
        sold_by_product[v["productId"]] = sold_by_product.get(v["productId"], 0) + sold.get(v["_id"], 0)
    forecasts = {pid: demand_forecast(ctx, p, codes, days) for pid, p in by_id.items() if sold_by_product.get(pid)}
    items = []
    for v in stock:
        fc = forecasts.get(v["productId"])
        if not fc:
            continue
        share = sold.get(v["_id"], 0) / sold_by_product[v["productId"]]
        expected = round(fc["expected_units"] * share)
        need = expected + int(v["minimum"]) - int(v["units"])
        if need > 0:
            items.append({"sku": v["sku"], "product": fc["product"], "in_stock": int(v["units"]),
                          "expected_demand": expected, "minimum_stock": int(v["minimum"]),
                          "suggested_order": int(need), "trend": fc["trend"]})
    items.sort(key=lambda i: (i["in_stock"] - i["minimum_stock"], -i["suggested_order"]))
    top = items[:12]
    where = " and ".join(l["name"] for l in ctx.catalog.locations if l["code"] in codes)
    text = "; ".join(f"{i['sku']}: order {i['suggested_order']} (stock {i['in_stock']}, expected demand {i['expected_demand']})"
                     for i in top[:5])
    return Result("reorder_suggestions", "ok",
                  data={"days": days, "shops": codes, "where": where, "suggestions": top, "count": len(items)},
                  query=[{"collection": "stock_levels", "op": "aggregate", "pipeline": stock_pipeline},
                         {"collection": "sales", "op": "aggregate", "pipeline": sales_pipeline},
                         {"collection": "model", "op": "predict", "filter": {"products": len(forecasts), "shops": codes, "days": days}}],
                  sources=[_source("stock levels", ctx), _source("sales", ctx), _source("random forest forecast", ctx)],
                  summary=(f"{len(items)} variants at {where} need stock for the next {days} days. Most urgent: {text}." if top
                           else f"Stock at {where} covers the expected demand for the next {days} days."))


def help_template(ctx: Ctx, ents: Entities) -> Result:
    can = [t.description for t in TEMPLATES.values() if t.name != "help" and t.allowed(ctx.scope)]
    return Result("help", "ok", data={"can_answer": can},
                  summary="I can answer questions about: " + "; ".join(can) + ".")


TEMPLATES: dict[str, Template] = {t.name: t for t in [
    Template("stock_level", "stock of a product, optionally by size, colour or location", "stock:read", stock_level),
    Template("low_stock", "items at or below minimum stock", "stock:read", low_stock),
    Template("sales_summary", "sales, units and revenue over a period", ("sale:read", "account:own"), sales_summary),
    Template("top_products", "best-selling products over a period", ("sale:read", "dashboard:read"), top_products),
    Template("product_info", "prices, sizes and colours of a product", "product:read", product_info),
    Template("retailer_balances", "how much retailers owe", ("retailer:read", "account:own"), retailer_balances),
    Template("sales_forecast", "forecast of units a product will sell", "dashboard:read", sales_forecast),
    Template("reorder_suggestions", "what to reorder based on the forecast", "stock:read", reorder_suggestions),
    Template("help", "what the assistant can answer", "chat:use", help_template),
]}
