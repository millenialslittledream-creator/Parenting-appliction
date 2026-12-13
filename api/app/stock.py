"""F11 stock. Every change to on_hand goes through move(), which writes the ledger and raises A06."""
from .core import many, notify, one

# Units held by unpaid orders whose reservation has not run out.
RESERVED = ("coalesce((select sum(l.qty) from order_lines l join orders o on o.id = l.order_id"
            " where l.variant_id = v.id and o.status = 'pending_payment' and o.reserved_until > now()), 0)::int")


def move(db, variant_id, delta: int, reason: str, ref: str | None = None, actor=None):
    """The caller holds the variant row lock. The on_hand >= 0 constraint is the last line of defence."""
    row = one(db, "update variants set on_hand = on_hand + %s where id = %s returning on_hand, low_stock_at, sku",
              delta, variant_id)
    db.execute("insert into stock_ledger (variant_id, delta, reason, ref, actor_id) values (%s, %s, %s, %s, %s)",
               (variant_id, delta, reason, ref, actor))
    crossed = row["on_hand"] <= row["low_stock_at"] < row["on_hand"] - delta
    if crossed:
        for staff in many(db, "select distinct user_id from staff_roles where role in ('owner', 'inventory')"):
            notify(db, staff["user_id"], "stock", f"Low stock: {row['sku']}",
                   f"{row['on_hand']} left.", "/staff", f"stock:{variant_id}:{ref}:{staff['user_id']}")
