"""F06 catalog and wishlist, F07 guest checkout with simulated settlement.

Server totals are authoritative. An unpaid order holds its units until `reserved_until`.
"""
import json
import os
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from . import stock
from .core import (DB, EMAIL_PATTERN, MaybeUser, Today, User, client_ip, digest, found, many, new_token, notify, one,
                   rate_limit, send)

router = APIRouter()

HOLD_MINUTES = 15
US_STATES = r"^[A-Z]{2}$"
# Unpaid orders hold stock, so limit how much one shopper can tie up.
MAX_UNITS = 20
MAX_OPEN_HOLDS = 3


def payments_enabled():
    """Live collection is not chosen yet, so only the simulator exists. PAYMENTS_MODE=off disables it."""
    if os.environ.get("PAYMENTS_MODE", "simulated") != "simulated":
        raise HTTPException(503, "Paid actions are not available yet.")


def catalog(db, where: str, *params) -> list[dict]:
    products = many(db, "select id, slug, name, description, category, custom_max_len, return_terms, delivery_note"
                        f" from products where active and {where} order by name", *params)
    variants = many(db, f"select v.id, v.product_id, v.sku, v.label, v.price_cents,"
                        f" greatest(v.on_hand - {stock.RESERVED}, 0) as available"
                        " from variants v where v.product_id = any(%s) order by v.sku",
                    [p["id"] for p in products])
    for p in products:
        p["variants"] = [v for v in variants if v["product_id"] == p["id"]]
    return products


@router.get("/products")
def products(db: DB, category: str | None = None, q: str | None = None):
    items = catalog(db, "(%s::text is null or category = %s) and (%s::text is null or name || ' ' || description"
                        " ilike '%%' || %s || '%%')", category, category, q, q)
    categories = many(db, "select distinct category from products where active order by 1")
    return {"items": items, "categories": [c["category"] for c in categories]}


@router.get("/products/{slug}")
def product(slug: str, db: DB):
    return found(next(iter(catalog(db, "slug = %s", slug)), None), "That product is not available.")


@router.get("/wishlist")
def wishlist(db: DB, user: User):
    return many(
        db,
        f"select v.id as variant_id, v.label, v.price_cents, p.slug, p.name,"
        f" greatest(v.on_hand - {stock.RESERVED}, 0) as available from wishlist w"
        " join variants v on v.id = w.variant_id join products p on p.id = v.product_id"
        " where w.user_id = %s order by w.created_at desc",
        user["id"],
    )


@router.put("/wishlist/{variant_id}")
def wish(variant_id: UUID, db: DB, user: User):
    found(one(db, "select 1 from variants where id = %s", variant_id))
    db.execute("insert into wishlist (user_id, variant_id) values (%s, %s) on conflict do nothing",
               (user["id"], variant_id))
    return {"ok": True}


@router.delete("/wishlist/{variant_id}")
def unwish(variant_id: UUID, db: DB, user: User):
    db.execute("delete from wishlist where user_id = %s and variant_id = %s", (user["id"], variant_id))
    return {"ok": True}


class Item(BaseModel):
    variant_id: UUID
    qty: int = Field(ge=1, le=20)
    customization: str | None = Field(None, max_length=100)


class Cart(BaseModel):
    items: list[Item] = Field(min_length=1, max_length=30)
    state: str = Field(pattern=US_STATES)
    delivery: Literal["standard", "express"] = "standard"
    discount_code: str | None = Field(None, max_length=30)


def price(db, cart: Cart, on, *, lock: bool = False) -> dict:
    ids = sorted({i.variant_id for i in cart.items})
    if lock:
        # Lock first, count afterwards: the next statement then sees orders committed while we waited.
        db.execute("select id from variants where id = any(%s) order by id for update", (ids,))
    rows = {r["id"]: r for r in many(
        db,
        f"select v.id, v.sku, v.label, v.price_cents, p.name, p.custom_max_len, p.active,"
        f" v.on_hand - {stock.RESERVED} as available from variants v join products p on p.id = v.product_id"
        f" where v.id = any(%s) order by v.id",
        ids,
    )}
    wanted: dict = {}
    lines = []
    for item in cart.items:
        row = rows.get(item.variant_id)
        if not row or not row["active"]:
            raise HTTPException(409, "Something in your cart is no longer sold. Please remove it.")
        text = (item.customization or "").strip()
        if row["custom_max_len"] and not 0 < len(text) <= row["custom_max_len"]:
            raise HTTPException(422, f"{row['name']} needs personalisation text of up to "
                                     f"{row['custom_max_len']} characters.")
        if text and not row["custom_max_len"]:
            raise HTTPException(422, f"{row['name']} cannot be personalised.")
        wanted[item.variant_id] = wanted.get(item.variant_id, 0) + item.qty
        if wanted[item.variant_id] > row["available"]:
            left = max(row["available"], 0)
            raise HTTPException(409, f"{row['name']}, {row['label']}: "
                                     f"{'sold out' if not left else f'only {left} left'}.")
        lines.append({"variant_id": item.variant_id, "sku": row["sku"], "name": row["name"], "label": row["label"],
                      "unit_cents": row["price_cents"], "qty": item.qty, "customization": text or None})
    destination = one(db, "select * from destinations where state = %s", cart.state)
    if not destination:
        raise HTTPException(422, "We cannot ship to that state yet. Your cart is saved.")
    subtotal = sum(line["unit_cents"] * line["qty"] for line in lines)
    discount, code = 0, (cart.discount_code or "").strip().upper() or None
    if code:
        row = one(db, "select * from discounts where code = %s and active and (expires_on is null or expires_on >= %s)",
                  code, on)
        if not row:
            raise HTTPException(422, "That discount code is not valid.")
        if subtotal < row["min_subtotal_cents"]:
            raise HTTPException(422, f"That code needs a subtotal of ${row['min_subtotal_cents'] / 100:.2f}.")
        discount = subtotal * row["percent"] // 100
    shipping = destination[f"{cart.delivery}_cents"]
    tax = (subtotal - discount) * destination["tax_bps"] // 10000
    return {"lines": lines, "discount_code": code, "subtotal_cents": subtotal, "discount_cents": discount,
            "shipping_cents": shipping, "tax_cents": tax, "total_cents": subtotal - discount + shipping + tax}


@router.post("/quote")
def quote(cart: Cart, db: DB, on: Today):
    return price(db, cart, on)


class Address(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    line1: str = Field(min_length=1, max_length=120)
    line2: str = Field("", max_length=120)
    city: str = Field(min_length=1, max_length=60)
    zip: str = Field(pattern=r"^\d{5}(-\d{4})?$")


class OrderIn(Cart):
    email: str = Field(pattern=EMAIL_PATTERN, max_length=200)
    address: Address
    gift_message: str | None = Field(None, max_length=200)
    idempotency_key: str = Field(min_length=8, max_length=80)
    expected_total_cents: int


@router.post("/orders")
def place_order(body: OrderIn, request: Request, db: DB, user: MaybeUser, on: Today):
    rate_limit(f"order:{client_ip(request)}", 10)
    if sum(i.qty for i in body.items) > MAX_UNITS:
        raise HTTPException(422, f"One order can hold up to {MAX_UNITS} items.")
    payload = digest(json.dumps(body.model_dump(mode="json", exclude={"idempotency_key"}), sort_keys=True))
    # Serialises a double submit of the same checkout.
    db.execute("select pg_advisory_xact_lock(hashtext(%s))", (body.idempotency_key,))
    existing = one(db, "select access_token, payload_hash from orders where idempotency_key = %s",
                   body.idempotency_key)
    if existing:
        if existing["payload_hash"] != payload:
            raise HTTPException(409, "This checkout was already used. Review your cart and try again.")
        return {"token": existing["access_token"]}
    held = one(db, "select count(*) as n from orders where email = %s and status = 'pending_payment'"
                   " and reserved_until > now()", body.email.lower())
    if held["n"] >= MAX_OPEN_HOLDS:
        raise HTTPException(429, "You have unpaid orders still holding items. Pay or cancel one first.")
    totals = price(db, body, on, lock=True)
    if totals["total_cents"] != body.expected_total_cents:
        raise HTTPException(409, "A price or rate changed. Review the new total before placing the order.")
    token = new_token()
    order = one(
        db,
        "insert into orders (user_id, access_token, idempotency_key, payload_hash, email, address, delivery,"
        " gift_message, discount_code, subtotal_cents, discount_cents, shipping_cents, tax_cents, total_cents,"
        " status, payment_status, reserved_until) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,"
        " 'pending_payment', 'pending', now() + make_interval(mins => %s)) returning id",
        user["id"] if user else None, token, body.idempotency_key, payload, body.email.lower(),
        Jsonb({**body.address.model_dump(), "state": body.state}), body.delivery, body.gift_message,
        totals["discount_code"], totals["subtotal_cents"], totals["discount_cents"], totals["shipping_cents"],
        totals["tax_cents"], totals["total_cents"], HOLD_MINUTES,
    )
    for line in totals["lines"]:
        db.execute(
            "insert into order_lines (order_id, variant_id, sku, name, label, unit_cents, qty, customization)"
            " values (%s, %s, %s, %s, %s, %s, %s, %s)",
            (order["id"], line["variant_id"], line["sku"], line["name"], line["label"], line["unit_cents"],
             line["qty"], line["customization"]),
        )
    return {"token": token}


def order_view(db, order: dict) -> dict:
    hidden = {"access_token", "idempotency_key", "payload_hash", "user_id"}
    return {
        **{k: v for k, v in order.items() if k not in hidden},
        "token": order["access_token"],
        "lines": many(db, "select id, name, label, sku, unit_cents, qty, customization, shipped_qty, refunded_qty"
                          " from order_lines where order_id = %s order by name, id", order["id"]),
        "shipments": many(db, "select tracking, lines, at, delivered_at from shipments where order_id = %s order by at",
                          order["id"]),
        "payments": many(db, "select kind, amount_cents, outcome, at from payments where order_id = %s order by at",
                         order["id"]),
    }


def order_by_token(db, token: str, *, lock: bool = False) -> dict:
    return found(one(db, f"select * from orders where access_token = %s {'for update' if lock else ''}", token),
                 "That order link is not available.")


@router.get("/orders")
def my_orders(db: DB, user: User):
    return many(db, "select access_token as token, number, status, total_cents, created_at from orders"
                    " where user_id = %s order by created_at desc", user["id"])


@router.get("/orders/{token}")
def read_order(token: str, db: DB):
    return order_view(db, order_by_token(db, token))


@router.post("/orders/{token}/cancel")
def cancel_order(token: str, db: DB):
    order = order_by_token(db, token, lock=True)
    if order["status"] != "pending_payment":
        raise HTTPException(409, "This order can no longer be cancelled here. Contact support.")
    db.execute("update orders set status = 'cancelled', reserved_until = null where id = %s", (order["id"],))
    return order_view(db, order_by_token(db, token))


class Pay(BaseModel):
    outcome: Literal["succeed", "decline", "delay"]
    reference: str = Field(min_length=8, max_length=80)


def settle(db, order: dict) -> str:
    """Consume the held units. A late or short payment goes to staff instead of promising a shipment."""
    live = one(db, "select 1 where %s and %s > now()", order["status"] == "pending_payment", order["reserved_until"])
    lines = many(db, "select variant_id, sum(qty)::int as qty from order_lines where order_id = %s"
                     " group by variant_id order by variant_id", order["id"])
    on_hand = {r["id"]: r["on_hand"] for r in many(
        db, "select id, on_hand from variants where id = any(%s) order by id for update",
        [line["variant_id"] for line in lines])}
    if not live or any(line["qty"] > on_hand[line["variant_id"]] for line in lines):
        return "needs_review"
    db.execute("update orders set status = 'paid' where id = %s", (order["id"],))
    for line in lines:
        stock.move(db, line["variant_id"], -line["qty"], "sale", f"order:{order['number']}")
    return "paid"


@router.post("/orders/{token}/pay")
def pay(token: str, body: Pay, db: DB):
    """Test settlement only. No card or bank details are ever collected."""
    payments_enabled()
    order = order_by_token(db, token, lock=True)
    reference = f"sim:{order['number']}:{body.reference}"
    if one(db, "select 1 from payments where reference = %s", reference):
        return order_view(db, order)  # a replayed settlement changes nothing
    if order["payment_status"] in ("paid", "refunded", "partially_refunded"):
        raise HTTPException(409, "This order is already paid.")
    if order["status"] != "pending_payment" and body.outcome != "succeed":
        raise HTTPException(409, "This order is closed.")
    db.execute("insert into payments (order_id, kind, amount_cents, outcome, reference)"
               " values (%s, 'charge', %s, %s, %s)", (order["id"], order["total_cents"], body.outcome, reference))
    if body.outcome != "succeed":
        db.execute("update orders set payment_status = %s where id = %s",
                   ("declined" if body.outcome == "decline" else "pending", order["id"]))
        return order_view(db, order_by_token(db, token))
    result = settle(db, order)
    db.execute("update orders set payment_status = 'paid', reserved_until = null, status = %s where id = %s",
               (result, order["id"]))
    message = ("Payment received. We are preparing your order." if result == "paid" else
               "Payment received, but the items were no longer held. Our team will contact you.")
    send(db, "email", order["email"], "order", f"Order {order['number']}", f"{message} /orders/{token}",
         f"receipt:{order['id']}")
    if order["user_id"]:
        notify(db, order["user_id"], "order", f"Order {order['number']}", message, f"/orders/{token}",
               f"receipt:{order['id']}")
    if result == "needs_review":
        for staff in many(db, "select distinct user_id from staff_roles where role in ('owner', 'fulfillment')"):
            notify(db, staff["user_id"], "finance", f"Order {order['number']} needs reconciliation",
                   "Payment arrived without held stock.", "/staff", f"review:{order['id']}:{staff['user_id']}")
    return order_view(db, order_by_token(db, token))
