import json

import pytest

from app.assistant.llm import FakeLLM
from app.assistant.service import Assistant
from app.db import QueryRejected
from app.forecaster import Forecaster

from .conftest import scope


@pytest.fixture(scope="module")
def forecaster():
    return Forecaster()


@pytest.fixture()
def bot(mongo, forecaster, tmp_path):
    return Assistant(mongo[1], None, forecaster, str(tmp_path / "log.jsonl"))


@pytest.mark.parametrize("question,template", [
    ("How many Lawn Kurtas in M are at Gujrat shop?", "stock_level"),
    ("what is running low?", "low_stock"),
    ("sales last 7 days", "sales_summary"),
    ("top products this month", "top_products"),
    ("price of the denim jacket", "product_info"),
    ("which retailers owe us money", "retailer_balances"),
    ("forecast fleece hoodie for next 4 weeks", "sales_forecast"),
    ("what should I reorder?", "reorder_suggestions"),
    ("hello", "help"),
])
def test_rules_pick_template(bot, question, template):
    assert bot.answer(question, scope("admin"), [])["template"] == template


def test_stock_level_numbers_come_from_the_database(bot):
    r = bot.answer("How many fleece hoodies in M are there?", scope("admin"), [])
    assert r["outcome"] == "ok" and r["params"]["size"] == "M"
    assert r["data"]["total_units"] == 342
    assert {x["location"]: x["units"] for x in r["data"]["by_location"]} == {"Warehouse": 300, "Gujrat shop": 40, "Gulberg shop": 2}
    assert r["trace"]["query"][0]["collection"] == "variants"
    assert r["answered_by"] == "template" and "342" in r["reply"]


def test_shop_staff_cannot_see_other_shop(bot):
    r = bot.answer("stock of fleece hoodie at gujrat", scope("glb"), [])
    assert r["outcome"] == "denied" and "own shop" in r["reply"]


def test_shop_staff_sales_are_scoped(bot):
    admin = bot.answer("sales last 7 days", scope("admin"), [])["data"]
    staff = bot.answer("sales last 7 days", scope("glb"), [])["data"]
    assert admin["orders"] == 5 and staff["orders"] == 2
    assert staff["revenue_pkr"] == 22500.0  # (3 + 2) x Rs 4,500


def test_cost_price_needs_permission(bot):
    assert "cost_price_pkr" in bot.answer("price of denim jacket", scope("admin"), [])["data"]
    assert "cost_price_pkr" not in bot.answer("price of denim jacket", scope("glb"), [])["data"]


def test_retailer_sees_only_own_balance(bot):
    r = bot.answer("how much do I owe?", scope("retailer"), [])
    assert [x["retailer"] for x in r["data"]["retailers"]] == ["Al-Noor Garments"]


def test_role_without_permission_is_denied(bot):
    r = bot.answer("what is running low?", scope("retailer"), [])
    assert r["outcome"] == "denied"


def test_follow_up_reuses_previous_template(bot):
    first = bot.answer("stock of fleece hoodie at gulberg", scope("admin"), [])
    history = [{"role": "user", "text": "stock of fleece hoodie at gulberg"},
               {"role": "assistant", "text": first["reply"], "template": first["template"], "params": first["params"]}]
    r = bot.answer("and at Gujrat?", scope("admin"), history)
    assert r["template"] == "stock_level" and r["picked_by"] == "follow_up"
    assert r["params"] == {**first["params"], "location_code": "GRT"}


def test_llm_answer_used_when_grounded(mongo, forecaster):
    llm = FakeLLM(["There are 342 Fleece Hoodies in size M: 300 in the warehouse, 40 at Gujrat and 2 at Gulberg."])
    r = Assistant(mongo[1], llm, forecaster).answer("how many fleece hoodies in M?", scope("admin"), [])
    assert r["grounded"] and r["answered_by"] == "fake" and r["reply"].startswith("There are 342")
    prompt = llm.calls[0]["messages"][-1]["content"]
    assert "DATA (stock_level)" in prompt and '"total_units": 342' in prompt


def test_llm_answer_with_invented_number_is_replaced(mongo, forecaster):
    llm = FakeLLM(["There are 500 Fleece Hoodies in size M."])
    r = Assistant(mongo[1], llm, forecaster).answer("how many fleece hoodies in M?", scope("admin"), [])
    assert not r["grounded"] and r["answered_by"] == "template"
    assert r["trace"]["ungrounded_numbers"] == ["500"] and "342" in r["reply"]


def test_llm_down_falls_back_to_template(mongo, forecaster):
    r = Assistant(mongo[1], FakeLLM(fail=True), forecaster).answer("sales last 7 days", scope("admin"), [])
    assert r["outcome"] == "ok" and r["answered_by"] == "template" and "5 sales" in r["reply"]


def test_llm_routes_when_no_rule_matches(mongo, forecaster):
    llm = FakeLLM(['{"template": "top_products", "product": null, "location": "Gulberg", "days": 7}', "Fleece Hoodie leads."])
    r = Assistant(mongo[1], llm, forecaster).answer("whats hot at gulberg rn", scope("admin"), [])
    assert r["picked_by"] == "llm" and r["template"] == "top_products" and r["params"]["location_code"] == "GLB"
    assert llm.calls[0]["schema"]["properties"]["template"]["enum"]  # constrained to template names


def test_llm_cannot_pick_unknown_template(mongo, forecaster):
    llm = FakeLLM(['{"template": "delete_everything", "product": null, "location": null, "days": null}'])
    r = Assistant(mongo[1], llm, forecaster).answer("zzz qqq", scope("admin"), [])
    assert r["template"] == "help" and r["picked_by"] == "fallback"


def test_forecast_and_reorder(bot):
    f = bot.answer("forecast fleece hoodie next 2 weeks", scope("admin"), [])["data"]
    assert f["days"] == 14 and f["sold_last_28_days"] == 10 and f["expected_units"] > 0
    assert f["shops"] == ["GLB", "GRT"] and f["trend"] in {"up", "down", "flat"}
    staff = bot.answer("forecast fleece hoodie", scope("glb"), [])["data"]
    assert staff["shops"] == ["GLB"]
    r = bot.answer("what should I reorder at gulberg?", scope("admin"), [])
    skus = [s["sku"] for s in r["data"]["suggestions"]]
    assert "FH-BS-M-NAV" in skus  # 2 in stock, minimum 10


def test_warehouse_has_no_forecast(bot):
    assert bot.answer("forecast fleece hoodie at the warehouse", scope("admin"), [])["outcome"] == "not_found"


def test_every_turn_is_logged(bot, tmp_path):
    bot.answer("sales last 7 days", scope("admin"), [])
    row = json.loads((tmp_path / "log.jsonl").read_text().splitlines()[-1])
    assert row["question"] == "sales last 7 days" and row["template"] == "sales_summary"
    assert row["query"][0]["pipeline"] and row["data"]["orders"] == 5 and row["reply"]


def test_readonly_db_blocks_writes_and_private_collections(mongo):
    db = mongo[1]
    with pytest.raises(QueryRejected):
        db.find("users", {})
    with pytest.raises(QueryRejected):
        db.aggregate("sales", [{"$match": {}}, {"$out": "hacked"}])
    with pytest.raises(QueryRejected):
        db.aggregate("sales", [{"$merge": {"into": "x"}}])
    with pytest.raises(QueryRejected):
        db.aggregate("sales", [{"$lookup": {"from": "users", "localField": "a", "foreignField": "b", "as": "u"}}])
    assert not hasattr(db, "insert_one") and not hasattr(db, "update_many")
