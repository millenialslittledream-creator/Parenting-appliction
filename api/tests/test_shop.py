"""F06 and F07: guest checkout, last-unit race, replay, late settlement (AT-01, AT-05)."""
from concurrent.futures import ThreadPoolExecutor

import psycopg

from conftest import ADMIN, Adult

ADDRESS = {"name": "Pat", "line1": "1 Main St", "city": "Austin", "zip": "78701"}


def variant(guest, slug, sku):
    return next(v for v in guest.get(f"/products/{slug}")["variants"] if v["sku"] == sku)


def order_body(guest, variant_id, key="checkout-0001", **extra):
    cart = {"items": [{"variant_id": variant_id, "qty": 1}], "state": "TX", **extra}
    if "items" in extra:
        return {**cart, "email": "pat@x.com", "address": ADDRESS, "idempotency_key": key}
    total = guest.post("/quote", cart)["total_cents"]
    return {**cart, "email": "pat@x.com", "address": ADDRESS, "idempotency_key": key, "expected_total_cents": total}


def sql(query):
    with psycopg.connect(ADMIN) as conn:
        cursor = conn.execute(query)
        return cursor.fetchall() if cursor.description else None


def test_quote_shows_delivered_price_and_blocks_what_it_cannot_price():
    guest = Adult()
    ring = variant(guest, "wooden-stacking-rings", "RNG-1")
    cart = {"items": [{"variant_id": ring["id"], "qty": 2}], "state": "TX", "discount_code": "welcome10"}
    totals = guest.post("/quote", cart)
    assert (totals["subtotal_cents"], totals["discount_cents"], totals["shipping_cents"]) == (4400, 440, 700)
    assert totals["total_cents"] == 4400 - 440 + 700 + 3960 * 625 // 10000
    guest.post("/quote", {**cart, "state": "ZZ"}, status=422)
    guest.post("/quote", {**cart, "discount_code": "NOPE"}, status=422)
    sold_out = variant(guest, "soft-nursing-gown", "GWN-L")
    guest.post("/quote", {"items": [{"variant_id": sold_out["id"], "qty": 1}], "state": "TX"}, status=409)
    blanket = guest.get("/products/name-blanket")["variants"][0]
    guest.post("/quote", {"items": [{"variant_id": blanket["id"], "qty": 1}], "state": "TX"}, status=422)
    guest.post("/quote", {"items": [{"variant_id": blanket["id"], "qty": 1, "customization": "Noa"}], "state": "TX"})


def test_guest_pays_once_even_if_everything_is_repeated():
    guest = Adult()
    ring = variant(guest, "wooden-stacking-rings", "RNG-1")
    body = order_body(guest, ring["id"])
    token = guest.post("/orders", body)["token"]
    assert guest.post("/orders", body)["token"] == token
    guest.post("/orders", {**body, "email": "other@x.com"}, status=409)
    assert guest.post(f"/orders/{token}/pay", {"outcome": "decline", "reference": "attempt-1"})["payment_status"] == "declined"
    for _ in range(2):
        order = guest.post(f"/orders/{token}/pay", {"outcome": "succeed", "reference": "attempt-2"})
    assert order["status"] == "paid" and len(order["payments"]) == 2
    assert variant(guest, "wooden-stacking-rings", "RNG-1")["available"] == 19
    guest.post(f"/orders/{token}/pay", {"outcome": "succeed", "reference": "attempt-3"}, status=409)
    guest.get("/orders/not-a-real-token", status=404)
    assert sql("select count(*) from parenting.messages where purpose = 'order'") == [(1,)]


def test_two_buyers_cannot_both_get_the_last_costume():
    a, b = Adult(), Adult()
    last = variant(a, "little-star-costume", "STR-36")
    bodies = [order_body(a, last["id"], "buyer-a-0001"), order_body(b, last["id"], "buyer-b-0001")]
    with ThreadPoolExecutor(2) as pool:
        codes = sorted(pool.map(lambda pair: pair[0].http.post("/api/orders", json=pair[1]).status_code,
                                zip((a, b), bodies)))
    assert codes == [200, 409]


def test_late_payment_after_the_hold_goes_to_staff_and_moves_no_stock():
    guest = Adult()
    ring = variant(guest, "wooden-stacking-rings", "RNG-1")
    token = guest.post("/orders", order_body(guest, ring["id"]))["token"]
    assert variant(guest, "wooden-stacking-rings", "RNG-1")["available"] == 19
    sql("update parenting.orders set reserved_until = now() - interval '1 minute'")
    assert variant(guest, "wooden-stacking-rings", "RNG-1")["available"] == 20
    order = guest.post(f"/orders/{token}/pay", {"outcome": "succeed", "reference": "late-pay-1"})
    assert order["status"] == "needs_review"
    assert variant(guest, "wooden-stacking-rings", "RNG-1")["available"] == 20


def test_one_shopper_cannot_hold_all_the_stock():
    guest = Adult()
    ring = variant(guest, "wooden-stacking-rings", "RNG-1")
    for n in range(3):
        guest.post("/orders", order_body(guest, ring["id"], f"hold-key-{n}00"))
    guest.post("/orders", order_body(guest, ring["id"], "hold-key-900"), status=429)
    big = order_body(guest, ring["id"], "hold-key-901", items=[{"variant_id": ring["id"], "qty": 20},
                                                              {"variant_id": ring["id"], "qty": 1}])
    big["expected_total_cents"] = 1
    guest.post("/orders", {**big, "email": "other@x.com"}, status=422)


def test_wishlist_needs_sign_in():
    guest = Adult()
    ring = variant(guest, "wooden-stacking-rings", "RNG-1")
    guest.put(f"/wishlist/{ring['id']}", status=401)
    ana = Adult("ana@x.com")
    ana.put(f"/wishlist/{ring['id']}")
    assert [w["name"] for w in ana.get("/wishlist")] == ["Wooden stacking rings"]
    ana.delete(f"/wishlist/{ring['id']}")
    assert ana.get("/wishlist") == []
