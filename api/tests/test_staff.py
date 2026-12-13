"""F10 to F12: roles, receiving, invoices, shipping, refunds, design proofs, directory (AT-05, AT-07)."""
from conftest import TODAY, Adult
from test_content import grant, owner
from test_events import draft
from test_shop import order_body, sql, variant


def stock_of(boss, sku):
    return next(v for v in boss.get("/staff/products") if v["sku"] == sku)


def test_partial_receipt_invoice_and_duplicate_flag():
    boss = owner()
    gown = stock_of(boss, "GWN-L")
    supplier = boss.post("/staff/suppliers", {"name": "Mill Co"})["id"]
    po = boss.post("/staff/purchase-orders", {"supplier_id": supplier, "lines": [
        {"variant_id": gown["variant_id"], "qty": 10, "unit_cost_cents": 1500}]})["id"]
    line = boss.get("/staff/purchasing")["purchase_orders"][0]["lines"][0]["id"]
    receipt = {"po_id": po, "idempotency_key": "rcpt-0001",
               "lines": [{"line_id": line, "received": 6, "rejected": 1, "damaged": 1}]}
    boss.post("/staff/receipts", receipt, status=409)  # not approved yet
    boss.post(f"/staff/purchase-orders/{po}/approve")
    first = boss.post("/staff/receipts", receipt)
    assert boss.post("/staff/receipts", receipt) == first
    order = boss.get("/staff/purchasing")["purchase_orders"][0]
    assert order["status"] == "partly_received" and order["lines"][0]["received"] == 6
    assert stock_of(boss, "GWN-L")["on_hand"] == 6
    boss.post("/staff/receipts", {**receipt, "idempotency_key": "rcpt-0002"}, status=409)  # 6 + 6 > 10

    invoice = {"supplier_id": supplier, "po_id": po, "number": "INV-7", "total_cents": 9000}
    one = boss.post("/staff/invoices", invoice)
    assert one["possible_duplicate"] is False
    assert boss.post("/staff/invoices", invoice)["possible_duplicate"] is True
    boss.post(f"/staff/invoices/{one['id']}/pay", {"amount_cents": 4000})
    boss.post(f"/staff/invoices/{one['id']}/pay", {"amount_cents": 6000}, status=409)
    statuses = {i["status"] for i in boss.get("/staff/purchasing")["invoices"] if i["id"] == one["id"]}
    assert statuses == {"part paid"}


def test_ship_partial_refund_and_inspected_return():
    boss, guest = owner(), Adult()
    ring = variant(guest, "wooden-stacking-rings", "RNG-1")
    cart = {"items": [{"variant_id": ring["id"], "qty": 3}], "state": "TX"}
    total = guest.post("/quote", cart)["total_cents"]
    body = {**order_body(guest, ring["id"]), "items": cart["items"], "expected_total_cents": total}
    token = guest.post("/orders", body)["token"]
    order_id = boss.get("/staff/orders")[0]["id"]
    line = boss.get("/staff/orders")[0]["lines"][0]["id"]
    ship = {"tracking": "TRK123", "lines": [{"line_id": line, "qty": 2}]}
    boss.post(f"/staff/orders/{order_id}/ship", ship, status=409)  # unpaid never ships
    guest.post(f"/orders/{token}/pay", {"outcome": "succeed", "reference": "paid-0001"})
    boss.post(f"/staff/orders/{order_id}/ship", ship)
    assert guest.get(f"/orders/{token}")["status"] == "processing"

    refund = {"amount_cents": 2200, "lines": [{"line_id": line, "qty": 1}], "reference": "refund-0001"}
    boss.post(f"/staff/orders/{order_id}/refund", refund)
    boss.post(f"/staff/orders/{order_id}/refund", refund)  # replay
    assert guest.get(f"/orders/{token}")["payment_status"] == "partially_refunded"
    boss.post(f"/staff/orders/{order_id}/refund", {**refund, "amount_cents": total, "lines": [],
                                                   "reference": "refund-0002"}, status=409)
    assert stock_of(boss, "RNG-1")["on_hand"] == 17  # a refund alone restocks nothing
    boss.post(f"/staff/orders/{order_id}/restock", {"line_id": line, "qty": 1})
    boss.post(f"/staff/orders/{order_id}/restock", {"line_id": line, "qty": 1}, status=409)
    assert stock_of(boss, "RNG-1")["on_hand"] == 18


def test_late_payment_can_be_allocated_and_low_stock_alerts_once():
    boss, guest = owner(), Adult()
    star = variant(guest, "little-star-costume", "STR-03")
    token = guest.post("/orders", order_body(guest, star["id"]))["token"]
    sql("update parenting.orders set reserved_until = now() - interval '1 minute'")
    guest.post(f"/orders/{token}/pay", {"outcome": "succeed", "reference": "late-0001"})
    order_id = boss.get("/staff/orders")[0]["id"]
    boss.post(f"/staff/orders/{order_id}/reconcile", {"action": "allocate"})
    assert guest.get(f"/orders/{token}")["status"] == "paid" and stock_of(boss, "STR-03")["on_hand"] == 3
    variant_id = stock_of(boss, "STR-03")["variant_id"]
    for _ in range(2):
        boss.post(f"/staff/variants/{variant_id}/adjust", {"delta": -1, "reason": "damaged"})
    alerts = [n for n in boss.get("/notifications")["items"] if n["kind"] == "stock"]
    assert len(alerts) == 1


def test_bespoke_proof_must_be_current_before_publishing():
    boss = owner()
    host = Adult("ana@x.com")
    event = draft(host, bespoke=True, brief="Soft woodland animals")
    request = boss.get("/staff/design")[0]["id"]
    boss.post(f"/staff/design/{request}/proof", {"text": "version one"}, status=409)
    boss.post(f"/staff/design/{request}/quote", {"price_cents": 4500})
    boss.post(f"/staff/design/{request}/proof", {"text": "Proof one"})
    host.post(f"/events/{event}/publish", status=409)
    host.post(f"/events/{event}/design", {"approve": True})
    host.post(f"/events/{event}/publish", status=409)  # still unpaid
    host.post(f"/events/{event}/pay", {"outcome": "succeed", "reference": "bespoke-01"})
    page = host.get(f"/events/{event}")["event"]
    fields = {k: page[k] for k in ("title", "host_name", "starts_at", "timezone", "location", "description",
                                   "deadline", "max_party", "open_rsvp", "revision")}
    host._call("PUT", f"/events/{event}", 200, json={**fields, "location": "A new hall"})
    host.post(f"/events/{event}/publish", status=409)  # edit invalidated the approval
    host.post(f"/events/{event}/design", {"approve": True})
    host.post(f"/events/{event}/publish")


def test_roles_limit_access_and_revocation_is_immediate():
    boss = owner()
    packer = Adult("pack@x.com")
    grant(packer, "fulfillment")
    packer.get("/staff/orders")
    packer.get("/staff/products", status=403)
    packer.post("/staff/roles", {"email": "pack@x.com", "role": "owner"}, status=403)
    person = next(r for r in boss.get("/staff/roles") if r["email"] == "pack@x.com")
    boss.delete(f"/staff/roles/{person['user_id']}/fulfillment")
    packer.get("/staff/orders", status=403)
    me = next(r for r in boss.get("/staff/roles") if r["email"] == "boss@x.com")
    boss.delete(f"/staff/roles/{me['user_id']}/owner", status=409)
    assert boss.get("/staff/audit")
    assert boss.get("/records") == []  # owner role gives no view of family records


def test_directory_hides_expired_offers_and_suspended_providers():
    boss, guest = owner(), Adult()
    austin = guest.get("/providers?city=austin")["items"]
    expired = next(p for p in austin if p["category"] == "decorator")
    assert expired["offer_expired"] is (str(TODAY) > "2026-11-30") and expired["offer_code"] is None
    boss.patch(f"/staff/providers/{expired['id']}", {"active": False})
    assert len(guest.get("/providers?city=Austin")["items"]) == len(austin) - 1
    assert guest.get("/providers?city=Nowhere")["items"] == []
