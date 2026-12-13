"""F10 staff workspace, F11 suppliers, stock, invoices and fulfilment. No route here reads family records."""
from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from . import stock
from .core import DB, EMAIL_PATTERN, Today, audit, found, many, notify, one, update
from .shop import order_view, payments_enabled, settle
from .staffauth import require

router = APIRouter(prefix="/staff")


@router.get("/dashboard")
def dashboard(db: DB, staff: dict = require("editor", "reviewer", "merch", "inventory", "fulfillment", "design")):
    return {
        "roles": sorted(staff["roles"]),
        "orders_to_act": one(db, "select count(*) as n from orders where status in ('paid','processing')")["n"],
        "orders_to_reconcile": one(db, "select count(*) as n from orders where status = 'needs_review'")["n"],
        "content_waiting": one(db, "select count(*) as n from content where status in ('in_review','approved')")["n"],
        "design_requests": one(db, "select count(*) as n from design_requests where status <> 'approved'")["n"],
        "failed_sends": one(db, "select count(*) as n from messages where status = 'failed'")["n"],
        "low_stock": many(db, "select v.sku, p.name, v.label, v.on_hand, v.low_stock_at from variants v"
                              " join products p on p.id = v.product_id where p.active and v.on_hand <= v.low_stock_at"
                              " order by v.on_hand, v.sku"),
        "expiring_offers": many(db, "select name, offer_code, offer_expires from providers where active and"
                                    " offer_expires between current_date - 30 and current_date + 30"
                                    " order by offer_expires"),
    }


# Roles

class RoleIn(BaseModel):
    email: str = Field(pattern=EMAIL_PATTERN)
    role: Literal["owner", "editor", "reviewer", "merch", "inventory", "fulfillment", "design"]


@router.get("/roles")
def list_roles(db: DB, staff: dict = require()):
    return many(db, "select u.id as user_id, u.name, u.email, s.role from staff_roles s join users u on"
                    " u.id = s.user_id order by u.email, s.role")


@router.post("/roles")
def add_role(body: RoleIn, db: DB, staff: dict = require()):
    person = found(one(db, "select id from users where email = %s", body.email.lower()),
                   "Ask them to create an account first.")
    db.execute("insert into staff_roles (user_id, role) values (%s, %s) on conflict do nothing",
               (person["id"], body.role))
    audit(db, staff["id"], f"grant:{body.role}", "user", person["id"])
    return {"ok": True}


@router.delete("/roles/{user_id}/{role}")
def remove_role(user_id: UUID, role: str, db: DB, staff: dict = require()):
    if role == "owner" and one(db, "select count(*) as n from staff_roles where role = 'owner'")["n"] <= 1:
        raise HTTPException(409, "There has to be at least one owner.")
    db.execute("delete from staff_roles where user_id = %s and role = %s", (user_id, role))
    db.execute("update sessions set staff_unlocked = false where user_id = %s and not exists"
               " (select 1 from staff_roles where user_id = %s)", (user_id, user_id))
    audit(db, staff["id"], f"revoke:{role}", "user", user_id)
    return {"ok": True}


@router.get("/audit")
def audit_log(db: DB, staff: dict = require()):
    return many(db, "select a.action, a.entity, a.entity_id, a.at, u.name as actor from audit a left join users u"
                    " on u.id = a.actor_id order by a.id desc limit 100")


# Catalog and stock

@router.get("/products")
def staff_products(db: DB, staff: dict = require("merch", "inventory")):
    return many(db, f"select v.id as variant_id, p.id as product_id, p.name, p.active, v.sku, v.label,"
                    f" v.price_cents, v.cost_cents, v.on_hand, {stock.RESERVED} as reserved, v.low_stock_at"
                    " from variants v join products p on p.id = v.product_id order by p.name, v.sku")


class ProductIn(BaseModel):
    slug: str = Field(pattern=r"^[a-z0-9-]{3,60}$")
    name: str = Field(min_length=2, max_length=100)
    description: str = Field(min_length=2, max_length=2000)
    category: str = Field(min_length=2, max_length=40)
    custom_max_len: int = Field(0, ge=0, le=100)
    return_terms: str = Field(min_length=2, max_length=500)
    delivery_note: str = Field("", max_length=300)


@router.post("/products")
def add_product(body: ProductIn, db: DB, staff: dict = require("merch")):
    if one(db, "select 1 from products where slug = %s", body.slug):
        raise HTTPException(409, "That address is already used.")
    data = body.model_dump()
    row = one(db, f"insert into products ({', '.join(data)}) values ({', '.join(['%s'] * len(data))}) returning id",
              *data.values())
    audit(db, staff["id"], "add", "product", row["id"])
    return row


class Active(BaseModel):
    active: bool


@router.patch("/products/{product_id}")
def toggle_product(product_id: UUID, body: Active, db: DB, staff: dict = require("merch")):
    update(db, "products", product_id, {"active": body.active})
    audit(db, staff["id"], "activate" if body.active else "suspend", "product", product_id)
    return {"ok": True}


class VariantIn(BaseModel):
    product_id: UUID
    sku: str = Field(min_length=2, max_length=40)
    label: str = Field(min_length=1, max_length=60)
    price_cents: int = Field(ge=0, le=1_000_000)
    cost_cents: int = Field(0, ge=0, le=1_000_000)
    low_stock_at: int = Field(2, ge=0, le=1000)


@router.post("/variants")
def add_variant(body: VariantIn, db: DB, staff: dict = require()):
    found(one(db, "select 1 from products where id = %s", body.product_id))
    if one(db, "select 1 from variants where sku = %s", body.sku):
        raise HTTPException(409, "That SKU already exists.")
    data = body.model_dump()
    row = one(db, f"insert into variants ({', '.join(data)}) values ({', '.join(['%s'] * len(data))}) returning id",
              *data.values())
    audit(db, staff["id"], "add", "variant", row["id"])
    return row


class Price(BaseModel):
    price_cents: int = Field(ge=0, le=1_000_000)


@router.patch("/variants/{variant_id}")
def set_price(variant_id: UUID, body: Price, db: DB, staff: dict = require()):
    update(db, "variants", variant_id, {"price_cents": body.price_cents})
    audit(db, staff["id"], "price", "variant", variant_id)
    return {"ok": True}


class Adjust(BaseModel):
    delta: int = Field(ge=-10000, le=10000)
    reason: str = Field(min_length=3, max_length=200)


@router.post("/variants/{variant_id}/adjust")
def adjust(variant_id: UUID, body: Adjust, db: DB, staff: dict = require("inventory")):
    row = found(one(db, "select on_hand from variants where id = %s for update", variant_id))
    if row["on_hand"] + body.delta < 0:
        raise HTTPException(409, "Stock cannot go below zero.")
    stock.move(db, variant_id, body.delta, f"adjust: {body.reason}", None, staff["id"])
    audit(db, staff["id"], "adjust", "variant", variant_id)
    return {"ok": True}


# Suppliers, purchase orders, receiving, invoices

class SupplierIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    contact: str = Field("", max_length=200)
    terms: str = Field("", max_length=500)
    lead_days: int = Field(14, ge=0, le=365)


@router.get("/purchasing")
def purchasing(db: DB, staff: dict = require("inventory")):
    lines = many(db, "select l.*, v.sku from po_lines l join variants v on v.id = l.variant_id order by v.sku")
    orders = many(db, "select o.*, s.name as supplier from purchase_orders o join suppliers s on"
                      " s.id = o.supplier_id order by o.number desc")
    for order in orders:
        order["lines"] = [line for line in lines if line["po_id"] == order["id"]]
    return {
        "suppliers": many(db, "select * from suppliers order by name"),
        "purchase_orders": orders,
        "invoices": many(db, "select i.*, s.name as supplier, case when paid_cents = 0 then 'unpaid'"
                             " when paid_cents < total_cents then 'part paid' else 'paid' end as status"
                             " from invoices i join suppliers s on s.id = i.supplier_id order by i.created_at desc"),
    }


@router.post("/suppliers")
def add_supplier(body: SupplierIn, db: DB, staff: dict = require("inventory")):
    data = body.model_dump()
    return one(db, "insert into suppliers (name, contact, terms, lead_days) values (%s, %s, %s, %s) returning id",
               *data.values())


class PoLine(BaseModel):
    variant_id: UUID
    qty: int = Field(ge=1, le=10000)
    unit_cost_cents: int = Field(ge=0, le=1_000_000)


class PoIn(BaseModel):
    supplier_id: UUID
    expected_on: date | None = None
    lines: list[PoLine] = Field(min_length=1, max_length=50)


@router.post("/purchase-orders")
def add_po(body: PoIn, db: DB, staff: dict = require("inventory")):
    found(one(db, "select 1 from suppliers where id = %s", body.supplier_id), "Supplier not found.")
    po = one(db, "insert into purchase_orders (supplier_id, expected_on) values (%s, %s) returning id, number",
             body.supplier_id, body.expected_on)
    for line in body.lines:
        found(one(db, "select 1 from variants where id = %s", line.variant_id), "Unknown product variant.")
        db.execute("insert into po_lines (po_id, variant_id, qty, unit_cost_cents) values (%s, %s, %s, %s)",
                   (po["id"], line.variant_id, line.qty, line.unit_cost_cents))
    audit(db, staff["id"], "draft", "purchase_order", po["id"])
    return po


@router.post("/purchase-orders/{po_id}/approve")
def approve_po(po_id: UUID, db: DB, staff: dict = require()):
    found(one(db, "update purchase_orders set status = 'approved' where id = %s and status = 'draft' returning id",
              po_id), "Only a draft order can be approved.")
    audit(db, staff["id"], "approve", "purchase_order", po_id)
    return {"ok": True}


class ReceiptLine(BaseModel):
    line_id: UUID
    received: int = Field(0, ge=0, le=10000)
    rejected: int = Field(0, ge=0, le=10000)
    damaged: int = Field(0, ge=0, le=10000)


class ReceiptIn(BaseModel):
    po_id: UUID
    idempotency_key: str = Field(min_length=8, max_length=80)
    lines: list[ReceiptLine] = Field(min_length=1, max_length=50)


@router.post("/receipts")
def receive(body: ReceiptIn, db: DB, staff: dict = require("inventory")):
    """Only accepted units become stock. Rejected and damaged units are recorded separately."""
    po = found(one(db, "select * from purchase_orders where id = %s for update", body.po_id))
    existing = one(db, "select id from receipts where idempotency_key = %s", body.idempotency_key)
    if existing:
        return existing
    if po["status"] not in ("approved", "partly_received"):
        raise HTTPException(409, "This purchase order is not open for receiving.")
    for item in sorted(body.lines, key=lambda line: str(line.line_id)):
        line = found(one(db, "select * from po_lines where id = %s and po_id = %s for update",
                         item.line_id, body.po_id), "That line is not on this order.")
        if line["received"] + item.received > line["qty"]:
            raise HTTPException(409, "That is more than was ordered. Check the count.")
        db.execute("update po_lines set received = received + %s, rejected = rejected + %s, damaged = damaged + %s"
                   " where id = %s", (item.received, item.rejected, item.damaged, item.line_id))
        if item.received:
            db.execute("select 1 from variants where id = %s for update", (line["variant_id"],))
            stock.move(db, line["variant_id"], item.received, "receipt", f"po:{po['number']}", staff["id"])
    open_units = one(db, "select coalesce(sum(qty - received), 0)::int as n from po_lines where po_id = %s",
                     body.po_id)["n"]
    update(db, "purchase_orders", body.po_id, {"status": "partly_received" if open_units else "received"})
    receipt = one(db, "insert into receipts (po_id, idempotency_key, lines, actor_id) values (%s, %s, %s, %s)"
                      " returning id", body.po_id, body.idempotency_key,
                  Jsonb([line.model_dump(mode="json") for line in body.lines]), staff["id"])
    audit(db, staff["id"], "receive", "purchase_order", body.po_id)
    return receipt


class InvoiceIn(BaseModel):
    supplier_id: UUID
    po_id: UUID | None = None
    number: str = Field(min_length=1, max_length=60)
    total_cents: int = Field(ge=0, le=100_000_000)


@router.post("/invoices")
def add_invoice(body: InvoiceIn, db: DB, staff: dict = require("inventory")):
    found(one(db, "select 1 from suppliers where id = %s", body.supplier_id), "Supplier not found.")
    duplicate = bool(one(db, "select 1 from invoices where supplier_id = %s and lower(number) = lower(%s)",
                         body.supplier_id, body.number))
    row = one(db, "insert into invoices (supplier_id, po_id, number, total_cents, possible_duplicate)"
                  " values (%s, %s, %s, %s, %s) returning id, possible_duplicate",
              body.supplier_id, body.po_id, body.number, body.total_cents, duplicate)
    audit(db, staff["id"], "add", "invoice", row["id"])
    return row


class Amount(BaseModel):
    amount_cents: int = Field(ge=1, le=100_000_000)


@router.post("/invoices/{invoice_id}/pay")
def pay_invoice(invoice_id: UUID, body: Amount, db: DB, staff: dict = require()):
    """Records a payment made outside the site. It moves no money."""
    row = found(one(db, "select * from invoices where id = %s for update", invoice_id))
    if row["paid_cents"] + body.amount_cents > row["total_cents"]:
        raise HTTPException(409, "That is more than is owed.")
    update(db, "invoices", invoice_id, {"paid_cents": row["paid_cents"] + body.amount_cents})
    audit(db, staff["id"], "record_payment", "invoice", invoice_id)
    return {"ok": True}


# Orders

@router.get("/orders")
def staff_orders(db: DB, staff: dict = require("fulfillment")):
    orders = many(db, "select * from orders order by (status in ('needs_review','paid','processing')) desc,"
                      " created_at desc limit 100")
    return [{**order_view(db, o), "id": o["id"]} for o in orders]


def locked_order(db, order_id: UUID) -> dict:
    return found(one(db, "select * from orders where id = %s for update", order_id), "Order not found.")


class Qty(BaseModel):
    line_id: UUID
    qty: int = Field(ge=1, le=1000)


class Ship(BaseModel):
    tracking: str = Field(min_length=3, max_length=80)
    lines: list[Qty] = Field(min_length=1, max_length=50)


def order_line(db, order_id, line_id) -> dict:
    return found(one(db, "select * from order_lines where id = %s and order_id = %s for update", line_id, order_id),
                 "That line is not on this order.")


@router.post("/orders/{order_id}/ship")
def ship(order_id: UUID, body: Ship, db: DB, staff: dict = require("fulfillment")):
    order = locked_order(db, order_id)
    if order["status"] not in ("paid", "processing", "partially_refunded"):
        raise HTTPException(409, "Only a paid order with held stock can ship.")
    for item in body.lines:
        line = order_line(db, order_id, item.line_id)
        if line["shipped_qty"] + line["refunded_qty"] + item.qty > line["qty"]:
            raise HTTPException(409, "That is more than is left to ship.")
        db.execute("update order_lines set shipped_qty = shipped_qty + %s where id = %s", (item.qty, item.line_id))
    db.execute("insert into shipments (order_id, tracking, lines) values (%s, %s, %s)",
               (order_id, body.tracking, Jsonb([line.model_dump(mode="json") for line in body.lines])))
    remaining = one(db, "select coalesce(sum(greatest(qty - shipped_qty - refunded_qty, 0)), 0)::int as n"
                        " from order_lines where order_id = %s", order_id)["n"]
    update(db, "orders", order_id, {"status": "processing" if remaining else "shipped"})
    if order["user_id"]:
        notify(db, order["user_id"], "order", f"Order {order['number']} shipped", f"Tracking {body.tracking}",
               f"/orders/{order['access_token']}", f"ship:{order_id}:{body.tracking}")
    audit(db, staff["id"], "ship", "order", order_id)
    return {"ok": True}


@router.post("/orders/{order_id}/deliver")
def deliver(order_id: UUID, db: DB, staff: dict = require("fulfillment")):
    order = locked_order(db, order_id)
    if order["status"] != "shipped":
        raise HTTPException(409, "Only a fully shipped order can be marked delivered.")
    db.execute("update shipments set delivered_at = now() where order_id = %s and delivered_at is null", (order_id,))
    update(db, "orders", order_id, {"status": "delivered"})
    audit(db, staff["id"], "deliver", "order", order_id)
    return {"ok": True}


def money(db, order_id) -> dict:
    return one(db, "select coalesce(sum(amount_cents) filter (where kind = 'charge' and outcome = 'succeed'), 0)::int"
                   " as paid, coalesce(sum(amount_cents) filter (where kind = 'refund'), 0)::int as refunded"
                   " from payments where order_id = %s", order_id)


class Refund(BaseModel):
    amount_cents: int = Field(ge=1, le=10_000_000)
    lines: list[Qty] = Field(default_factory=list, max_length=50)
    reference: str = Field(min_length=8, max_length=80)


def apply_refund(db, order: dict, body: Refund, actor):
    reference = f"sim-refund:{order['number']}:{body.reference}"
    if one(db, "select 1 from payments where reference = %s", reference):
        return
    totals = money(db, order["id"])
    if totals["refunded"] + body.amount_cents > totals["paid"]:
        raise HTTPException(409, "Refunds cannot add up to more than was paid.")
    for item in body.lines:
        line = order_line(db, order["id"], item.line_id)
        if line["refunded_qty"] + item.qty > line["qty"]:
            raise HTTPException(409, "That is more units than were ordered.")
        db.execute("update order_lines set refunded_qty = refunded_qty + %s where id = %s", (item.qty, item.line_id))
    db.execute("insert into payments (order_id, kind, amount_cents, outcome, reference)"
               " values (%s, 'refund', %s, 'succeed', %s)", (order["id"], body.amount_cents, reference))
    state = "refunded" if totals["refunded"] + body.amount_cents == totals["paid"] else "partially_refunded"
    update(db, "orders", order["id"], {"status": state, "payment_status": state})
    if order["user_id"]:
        notify(db, order["user_id"], "order", f"Refund on order {order['number']}", f"${body.amount_cents / 100:.2f}",
               f"/orders/{order['access_token']}", reference)
    audit(db, actor, "refund", "order", order["id"])


@router.post("/orders/{order_id}/refund")
def refund(order_id: UUID, body: Refund, db: DB, staff: dict = require()):
    payments_enabled()
    apply_refund(db, locked_order(db, order_id), body, staff["id"])
    return {"ok": True}


@router.post("/orders/{order_id}/restock")
def restock(order_id: UUID, body: Qty, db: DB, staff: dict = require("fulfillment", "inventory")):
    """A refund alone never restocks. This records that a returned item passed inspection."""
    order = locked_order(db, order_id)
    line = order_line(db, order_id, body.line_id)
    if line["customization"]:
        raise HTTPException(409, "Personalised items cannot go back into stock.")
    if line["restocked_qty"] + body.qty > min(line["refunded_qty"], line["shipped_qty"]):
        raise HTTPException(409, "Only units that shipped and were refunded can be restocked.")
    db.execute("update order_lines set restocked_qty = restocked_qty + %s where id = %s", (body.qty, body.line_id))
    db.execute("select 1 from variants where id = %s for update", (line["variant_id"],))
    stock.move(db, line["variant_id"], body.qty, "inspected_return", f"order:{order['number']}", staff["id"])
    audit(db, staff["id"], "restock", "order", order_id)
    return {"ok": True}


class Reconcile(BaseModel):
    action: Literal["allocate", "refund"]


@router.post("/orders/{order_id}/reconcile")
def reconcile(order_id: UUID, body: Reconcile, db: DB, staff: dict = require()):
    order = locked_order(db, order_id)
    if order["status"] != "needs_review":
        raise HTTPException(409, "This order does not need reconciliation.")
    if body.action == "allocate":
        # settle() wants a live hold, so give it one inside this transaction.
        db.execute("update orders set status = 'pending_payment', reserved_until = now() + interval '1 minute'"
                   " where id = %s", (order_id,))
        if settle(db, locked_order(db, order_id)) != "paid":
            raise HTTPException(409, "There is no stock to allocate. Refund instead.")
        update(db, "orders", order_id, {"reserved_until": None})
        audit(db, staff["id"], "allocate", "order", order_id)
    else:
        payments_enabled()
        totals = money(db, order_id)
        apply_refund(db, order, Refund(amount_cents=totals["paid"] - totals["refunded"],
                                       reference=f"reconcile-{order_id}"), staff["id"])
    return {"ok": True}


# Bespoke design queue

@router.get("/design")
def design_queue(db: DB, staff: dict = require("design")):
    return many(db, "select d.id, d.status, d.brief, d.price_cents, d.revisions_allowed, d.revisions_used,"
                    " d.turnaround_days, d.proof_version, d.proof_text, d.change_note, e.title, e.host_name,"
                    " e.starts_at, e.timezone, e.location from design_requests d join events e on e.id = d.event_id"
                    " where e.status <> 'cancelled' order by (d.status = 'approved'), d.updated_at")


class Quote(BaseModel):
    price_cents: int = Field(ge=0, le=1_000_000)
    revisions_allowed: int = Field(2, ge=0, le=10)
    turnaround_days: int = Field(7, ge=1, le=90)


def design_row(db, request_id) -> dict:
    return found(one(db, "select d.*, e.host_id, e.id as event_id, e.paid from design_requests d join events e"
                         " on e.id = d.event_id where d.id = %s for update", request_id), "Request not found.")


@router.post("/design/{request_id}/quote")
def quote_design(request_id: UUID, body: Quote, db: DB, staff: dict = require("design")):
    row = design_row(db, request_id)
    if row["paid"]:
        raise HTTPException(409, "The host already paid the agreed price.")
    update(db, "design_requests", request_id, {**body.model_dump(), "status": "quoted"})
    notify(db, row["host_id"], "design", "Your design price is ready", "", f"/events/{row['event_id']}",
           f"quote:{request_id}:{body.price_cents}")
    audit(db, staff["id"], "quote", "design", request_id)
    return {"ok": True}


class Proof(BaseModel):
    text: str = Field(min_length=3, max_length=2000)


@router.post("/design/{request_id}/proof")
def send_proof(request_id: UUID, body: Proof, db: DB, staff: dict = require("design")):
    row = design_row(db, request_id)
    if row["price_cents"] is None:
        raise HTTPException(409, "Agree the price before sending a proof.")
    version = row["proof_version"] + 1
    update(db, "design_requests", request_id,
           {"status": "proof_ready", "proof_text": body.text, "proof_version": version, "approved_hash": None})
    notify(db, row["host_id"], "design", f"Proof {version} is ready to review", "", f"/events/{row['event_id']}",
           f"proof:{request_id}:{version}")
    audit(db, staff["id"], "proof", "design", request_id)
    return {"version": version}


# F12 directory administration

class ProviderIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    category: Literal["photographer", "decorator", "event_manager"]
    city: str = Field(min_length=2, max_length=60)
    description: str = Field("", max_length=500)
    phone: str | None = Field(None, max_length=30)
    email: str | None = Field(None, pattern=EMAIL_PATTERN)
    website: str | None = Field(None, pattern=r"^https://\S+$", max_length=200)
    offer: str | None = Field(None, max_length=200)
    offer_code: str | None = Field(None, max_length=30)
    offer_expires: date | None = None


@router.get("/providers")
def staff_providers(db: DB, staff: dict = require("merch")):
    return many(db, "select * from providers order by city, name")


@router.post("/providers")
def add_provider(body: ProviderIn, db: DB, on: Today, staff: dict = require("merch")):
    data = {**body.model_dump(), "verified_on": on}
    row = one(db, f"insert into providers ({', '.join(data)}) values ({', '.join(['%s'] * len(data))}) returning id",
              *data.values())
    audit(db, staff["id"], "add", "provider", row["id"])
    return row


@router.patch("/providers/{provider_id}")
def toggle_provider(provider_id: UUID, body: Active, db: DB, staff: dict = require("merch")):
    update(db, "providers", provider_id, {"active": body.active})
    audit(db, staff["id"], "activate" if body.active else "suspend", "provider", provider_id)
    return {"ok": True}
