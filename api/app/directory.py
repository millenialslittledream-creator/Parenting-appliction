"""F12 public local search. Only active, verified listings; an expired offer is never shown as valid."""
from fastapi import APIRouter

from .core import DB, Today, many

router = APIRouter()


@router.get("/providers")
def providers(db: DB, on: Today, city: str | None = None, category: str | None = None):
    rows = many(
        db,
        "select id, name, category, city, description, phone, email, website, offer, offer_code, offer_expires,"
        " verified_on from providers where active and verified_on is not null"
        " and (%s::text is null or lower(city) = lower(%s)) and (%s::text is null or category = %s) order by name",
        city, city, category, category,
    )
    for row in rows:
        row["offer_expired"] = bool(row["offer_expires"] and row["offer_expires"] < on)
        if row["offer_expired"]:
            row["offer"] = row["offer_code"] = None
    cities = many(db, "select distinct city from providers where active and verified_on is not null order by 1")
    return {"items": rows, "cities": [c["city"] for c in cities]}
