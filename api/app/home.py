"""F03 personalized home, F05 suggestions and the A03/A04 alerts.

There is no background worker: in-site reminders are computed when the adult visits,
and the daily cron (cron.py) sends the opted-in emails.
"""
from datetime import date, timedelta
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .content import card
from .core import DB, Today, User, found, many, notify, one, send
from .family import visible_profile, visible_profiles
from .records import list_tasks, visible_records

router = APIRouter()

SNOOZE_DAYS = 7


def suggestions(db, user_id, profile: dict, on: date) -> list[dict]:
    """Every schedule item for this profile's stage, with what we know about it.
    A missing record means receipt is unknown, never that something was not received."""
    info = profile["stage_info"]
    if info["point"] is None:
        return []
    items = many(db, "select key, kind, label, detail, from_point, to_point, version, source, reviewer"
                     " from schedule_items where active and stage = %s order by from_point, key", info["stage"])
    recorded = {r["item_key"] for r in visible_records(db, user_id, profile["id"]) if r["item_key"]}
    prefs = {p["item_key"]: p for p in many(
        db, "select * from reminder_prefs where user_id = %s and profile_id = %s", user_id, profile["id"])}
    result = []
    for item in items:
        pref = prefs.get(item["key"], {})
        if item["key"] in recorded:
            status = "recorded"
        elif pref.get("suppressed"):
            status = "stopped"
        elif pref.get("snoozed_until") and pref["snoozed_until"] > on:
            status = "snoozed"
        else:
            status = "unknown"
        window = ("upcoming" if info["point"] < item["from_point"]
                  else "earlier" if info["point"] > item["to_point"] else "now")
        result.append({**item, "status": status, "window": window})
    return result


def due_reminders(db, user_id, on: date, profiles: list[dict] | None = None) -> list[dict]:
    out = []
    for profile in profiles if profiles is not None else visible_profiles(db, user_id, on):
        if not profile["stage_info"]["eligible"]:
            continue
        out += [{**s, "profile_id": profile["id"], "profile_name": profile["name"]}
                for s in suggestions(db, user_id, profile, on) if s["window"] == "now" and s["status"] == "unknown"]
    return out


def stage_alert(db, user: dict, profile: dict):
    info = profile["stage_info"]
    if not info["eligible"]:
        return
    key = f"stage:{user['id']}:{profile['id']}:{info['point']}"
    title = f"{profile['name']}: {info['label']}"
    notify(db, user["id"], "stage", title, "There is new reading for this stage.", "/home", key)
    if user["email_opt_in"]:
        # Neutral on purpose: no child name or health detail leaves the site.
        send(db, "email", user["email"], "education", "New reading is ready",
             "Sign in to Little Dream to see it. You can turn these emails off in your account.", key)


def pick_profile(profiles: list[dict], profile_id: UUID | None) -> dict | None:
    if profile_id:
        return found(next((p for p in profiles if p["id"] == profile_id), None), "Profile not found.")
    current = [p for p in profiles if p["status"] not in ("transitioned", "ended")]
    return current[0] if current else None


@router.get("/home")
def home(db: DB, user: User, on: Today, profile_id: UUID | None = None):
    profiles = visible_profiles(db, user["id"], on)
    profile = pick_profile(profiles, profile_id)
    info = profile["stage_info"] if profile else None
    guides, products = [], []
    paused = bool(profile and profile["status"] == "paused")
    if info and info["eligible"]:
        stage_alert(db, user, profile)
        guides = [card(r) for r in many(
            db,
            "select slug, published from content where published is not null and published->>'stage' = %s"
            " and %s between (published->>'from_point')::int and (published->>'to_point')::int"
            " and published->>'perspective' in ('all', %s)"
            " order by (published->>'topic' = any(%s)) desc, (published->>'to_point')::int -"
            " (published->>'from_point')::int, slug limit 3",
            info["stage"], info["point"], user["perspective"], user["interests"],
        )]
    if not paused:
        # A paused profile gets neutral content and no shopping prompts.
        products = many(
            db,
            "select p.slug, p.name, min(v.price_cents) as from_cents from products p join variants v"
            " on v.product_id = p.id where p.active group by p.id order by p.name limit 3",
        )
    events = many(
        db,
        "select id, title, starts_at, status from events where host_id = %s and status <> 'cancelled'"
        " and starts_at >= %s order by starts_at limit 3",
        user["id"], on,
    )
    unread = one(db, "select count(*) as n from notifications where user_id = %s and read_at is null", user["id"])
    return {
        "profiles": profiles,
        "profile": profile,
        "guides": guides,
        "tasks": [t for t in list_tasks(db, user) if not t["done_at"]][:5],
        "reminders": due_reminders(db, user["id"], on, [profile]) if profile else [],
        "events": events,
        "products": products,
        "unread": unread["n"],
    }


@router.get("/progress/{profile_id}")
def progress(profile_id: UUID, db: DB, user: User, on: Today):
    visible_profile(db, user["id"], profile_id)
    profile = next(p for p in visible_profiles(db, user["id"], on) if p["id"] == profile_id)
    return {"profile": profile, "suggestions": suggestions(db, user["id"], profile, on),
            "records": visible_records(db, user["id"], profile_id)}


class ReminderAction(BaseModel):
    profile_id: UUID
    item_key: str
    action: Literal["snooze", "stop", "resume"]


@router.post("/reminders")
def reminder_action(body: ReminderAction, db: DB, user: User, on: Today):
    visible_profile(db, user["id"], body.profile_id)
    if not one(db, "select 1 from schedule_items where key = %s", body.item_key):
        raise HTTPException(404, "Not found.")
    suppressed = body.action == "stop"
    until = on + timedelta(days=SNOOZE_DAYS) if body.action == "snooze" else None
    db.execute(
        "insert into reminder_prefs (user_id, profile_id, item_key, suppressed, snoozed_until)"
        " values (%s, %s, %s, %s, %s) on conflict (user_id, profile_id, item_key)"
        " do update set suppressed = excluded.suppressed, snoozed_until = excluded.snoozed_until",
        (user["id"], body.profile_id, body.item_key, suppressed, until),
    )
    return {"ok": True}


@router.get("/notifications")
def notifications(db: DB, user: User, on: Today):
    return {
        "reminders": due_reminders(db, user["id"], on),
        "items": many(db, "select id, kind, title, body, link, read_at, created_at from notifications"
                          " where user_id = %s order by created_at desc limit 50", user["id"]),
    }


@router.post("/notifications/{notification_id}/read")
def mark_read(notification_id: UUID, db: DB, user: User):
    db.execute("update notifications set read_at = now() where id = %s and user_id = %s",
               (notification_id, user["id"]))
    return {"ok": True}
