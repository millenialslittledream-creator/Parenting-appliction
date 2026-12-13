"""F08 host studio and F09 invitations, RSVPs and delivery.

Guest contacts are host-only. A guest link shows one party; the shared link shows none.
Link tokens are stored as they are (hosts need to copy and resend them) in a schema the Data API cannot read.
"""
from datetime import date, datetime
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from .core import (DB, EMAIL_PATTERN, User, check_revision, client_ip, digest, found, many, new_token, notify, one,
                   rate_limit, send, update)
from .shop import payments_enabled

router = APIRouter()

PHONE = r"^\+?[0-9][0-9 ()-]{6,19}$"
MATERIAL = ("title", "starts_at", "timezone", "location")
PROOF_INPUTS = ("title", "host_name", "starts_at", "timezone", "location")


@router.get("/templates")
def templates(db: DB):
    return many(db, "select * from templates order by price_cents, name")


class EventFields(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    host_name: str = Field(min_length=1, max_length=80)
    starts_at: datetime
    timezone: str = Field(max_length=60)
    location: str = Field(min_length=1, max_length=200)
    description: str = Field("", max_length=1000)
    deadline: date
    max_party: int = Field(4, ge=1, le=20)
    open_rsvp: bool = False


def check_fields(body: EventFields):
    try:
        ZoneInfo(body.timezone)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(422, "Choose a valid time zone.")
    if body.starts_at.tzinfo:
        raise HTTPException(422, "Send the local date and time without an offset.")
    if body.deadline > body.starts_at.date():
        raise HTTPException(422, "The RSVP deadline has to be on or before the event date.")


class EventIn(EventFields):
    template_id: str
    bespoke: bool = False
    brief: str | None = Field(None, max_length=2000)


@router.post("/events")
def create_event(body: EventIn, db: DB, user: User):
    check_fields(body)
    found(one(db, "select 1 from templates where id = %s", body.template_id), "Template not found.")
    if body.bespoke and not (body.brief or "").strip():
        raise HTTPException(422, "Tell us what you would like designed.")
    data = body.model_dump(exclude={"brief"})
    event = one(
        db,
        f"insert into events (host_id, {', '.join(data)}) values (%s, {', '.join(['%s'] * len(data))}) returning id",
        user["id"], *data.values(),
    )
    if body.bespoke:
        db.execute("insert into design_requests (event_id, brief) values (%s, %s)", (event["id"], body.brief.strip()))
        for staff in many(db, "select distinct user_id from staff_roles where role in ('owner', 'design')"):
            notify(db, staff["user_id"], "design", "New bespoke design brief", body.title, "/staff",
                   f"brief:{event['id']}:{staff['user_id']}")
    return event


def hosted(db, user_id, event_id: UUID) -> dict:
    return found(one(db, "select * from events where id = %s and host_id = %s for update", event_id, user_id),
                 "Event not found.")


def fee_due(db, event: dict) -> int | None:
    """What still has to be paid before publishing. None means a bespoke price is not agreed yet."""
    if event["paid"]:
        return 0
    if event["bespoke"]:
        request = one(db, "select price_cents from design_requests where event_id = %s", event["id"])
        return request["price_cents"] if request else None
    return one(db, "select price_cents from templates where id = %s", event["template_id"])["price_cents"]


def proof_hash(event: dict) -> str:
    return digest("|".join(str(event[k]) for k in PROOF_INPUTS))


@router.get("/events")
def my_events(db: DB, user: User):
    return many(db, "select id, title, starts_at, timezone, status from events where host_id = %s order by starts_at",
                user["id"])


@router.get("/events/{event_id}")
def read_event(event_id: UUID, db: DB, user: User):
    event = hosted(db, user["id"], event_id)
    guests = many(db, "select id, name, email, phone, token, email_ok, sms_ok, max_party, response, adults,"
                      " children, note, responded_at from guests where event_id = %s order by name", event_id)
    attending = [g for g in guests if g["response"] == "attending"]
    return {
        "event": event,
        "template": one(db, "select * from templates where id = %s", event["template_id"]),
        "guests": guests,
        "counts": {
            "invited": len(guests),
            "awaiting": sum(g["response"] == "invited" for g in guests),
            "attending": len(attending),
            "declined": sum(g["response"] == "declined" for g in guests),
            "adults": sum(g["adults"] for g in attending),
            "children": sum(g["children"] for g in attending),
        },
        "design": one(db, "select status, brief, price_cents, revisions_allowed, revisions_used, turnaround_days,"
                          " proof_version, proof_text, change_note, approved_hash = %s as approval_current"
                          " from design_requests where event_id = %s", proof_hash(event), event_id),
        "fee_due_cents": fee_due(db, event),
        "messages": many(db, "select channel, purpose, recipient, status, created_at from messages"
                             " where event_id = %s order by created_at desc limit 100", event_id),
    }


def message_guests(db, event: dict, purpose: str, channels: list[str], dedupe: str, *, only_unanswered=False,
                   guest_ids: list[UUID] | None = None) -> dict:
    """Send to each guest on each channel they allow, at most once per dedupe key."""
    subjects = {"invite": "You are invited", "reminder": "Please reply", "update": "Event details changed",
                "cancel": "Event cancelled"}
    result = {"sent": 0, "suppressed": 0, "duplicate": 0, "no_permission": 0}
    for guest in many(db, "select * from guests where event_id = %s", event["id"]):
        if guest_ids is not None and guest["id"] not in guest_ids:
            continue
        if only_unanswered and guest["response"] != "invited":
            continue
        if purpose != "cancel" and purpose != "invite" and guest["response"] == "declined":
            continue
        for channel in channels:
            address = guest["email"] if channel == "email" else guest["phone"]
            if not address or not guest[f"{channel}_ok"]:
                result["no_permission"] += 1
                continue
            body = (f"{subjects[purpose]}: {event['title']}, {event['starts_at']:%b %d at %I:%M %p}."
                    f" /rsvp/{guest['token']}")
            status = send(db, channel, address, purpose, subjects[purpose], body,
                          f"{dedupe}:{guest['id']}:{channel}", event["id"])
            result[status] += 1
    return result


class EventPatch(EventFields):
    revision: int


@router.put("/events/{event_id}")
def edit_event(event_id: UUID, body: EventPatch, db: DB, user: User):
    event = hosted(db, user["id"], event_id)
    check_revision(event, body.revision)
    check_fields(body)
    if event["status"] == "cancelled":
        raise HTTPException(409, "This event was cancelled.")
    fields = body.model_dump(exclude={"revision"})
    changed = any(event[k] != fields[k] for k in MATERIAL)
    update(db, "events", event_id, fields, bump=True)
    if changed and event["status"] == "published":
        current = one(db, "select * from events where id = %s", event_id)
        message_guests(db, current, "update", ["email", "sms"], f"update:{event_id}:{current['revision']}")
    return {"revision": event["revision"] + 1}


@router.post("/events/{event_id}/publish")
def publish_event(event_id: UUID, db: DB, user: User):
    event = hosted(db, user["id"], event_id)
    if event["status"] != "draft":
        raise HTTPException(409, "Only a draft can be published.")
    if event["bespoke"]:
        design = one(db, "select approved_hash, status from design_requests where event_id = %s", event_id)
        if design["status"] != "approved" or design["approved_hash"] != proof_hash(event):
            raise HTTPException(409, "Approve the current design proof before publishing.")
    due = fee_due(db, event)
    if due is None or due > 0:
        raise HTTPException(409, "Payment is needed before this design can be published.")
    token = new_token()
    update(db, "events", event_id, {"status": "published", "share_token": token})
    return {"share_token": token}


class EventPay(BaseModel):
    tip_cents: int = Field(0, ge=0, le=20000)
    outcome: Literal["succeed", "decline"]
    reference: str = Field(min_length=8, max_length=80)


@router.post("/events/{event_id}/pay")
def pay_event(event_id: UUID, body: EventPay, db: DB, user: User):
    payments_enabled()
    event = hosted(db, user["id"], event_id)
    reference = f"sim-event:{event_id}:{body.reference}"
    if one(db, "select 1 from payments where reference = %s", reference):
        return {"paid": event["paid"]}
    due = fee_due(db, event)
    if due is None:
        raise HTTPException(409, "The design price has not been agreed yet.")
    amount = due + body.tip_cents
    if amount == 0:
        raise HTTPException(422, "There is nothing to pay.")
    db.execute("insert into payments (event_id, kind, amount_cents, outcome, reference)"
               " values (%s, 'charge', %s, %s, %s)", (event_id, amount, body.outcome, reference))
    if body.outcome == "succeed":
        db.execute("update events set paid = paid or %s, tip_cents = tip_cents + %s where id = %s",
                   (due > 0, body.tip_cents, event_id))
    return {"paid": event["paid"] or (body.outcome == "succeed" and due > 0)}


@router.post("/events/{event_id}/cancel")
def cancel_event(event_id: UUID, db: DB, user: User):
    event = hosted(db, user["id"], event_id)
    if event["status"] == "cancelled":
        return {"ok": True}
    update(db, "events", event_id, {"status": "cancelled"}, bump=True)
    if event["status"] == "published":
        message_guests(db, event, "cancel", ["email", "sms"], f"cancel:{event_id}")
    return {"ok": True}


@router.post("/events/{event_id}/revoke-link")
def revoke_link(event_id: UUID, db: DB, user: User):
    event = hosted(db, user["id"], event_id)
    if event["status"] != "published":
        raise HTTPException(409, "Publish the event first.")
    token = new_token()
    update(db, "events", event_id, {"share_token": token})
    return {"share_token": token}


class GuestIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    email: str | None = Field(None, pattern=EMAIL_PATTERN, max_length=200)
    phone: str | None = Field(None, pattern=PHONE)
    max_party: int | None = Field(None, ge=1, le=20)


@router.post("/events/{event_id}/guests")
def add_guest(event_id: UUID, body: GuestIn, db: DB, user: User):
    event = hosted(db, user["id"], event_id)
    if one(db, "select count(*) as n from guests where event_id = %s", event_id)["n"] >= 300:
        raise HTTPException(409, "The guest list is full.")
    # A typed phone number gives no SMS permission. The guest opts in from their own link.
    return one(
        db,
        "insert into guests (event_id, name, email, phone, token, email_ok, max_party)"
        " values (%s, %s, %s, %s, %s, %s, %s) returning id, token",
        event_id, body.name, body.email and body.email.lower(), body.phone, new_token(), bool(body.email),
        body.max_party or event["max_party"],
    )


class GuestPatch(BaseModel):
    response: Literal["invited", "attending", "declined"]
    adults: int = Field(ge=0, le=20)
    children: int = Field(ge=0, le=20)
    max_party: int = Field(ge=1, le=20)


@router.put("/events/{event_id}/guests/{guest_id}")
def correct_guest(event_id: UUID, guest_id: UUID, body: GuestPatch, db: DB, user: User):
    hosted(db, user["id"], event_id)
    found(one(db, "select 1 from guests where id = %s and event_id = %s", guest_id, event_id))
    fields = body.model_dump()
    if body.response != "attending":
        fields.update(adults=0, children=0)
    elif body.adults + body.children > body.max_party:
        raise HTTPException(422, "That is more people than this party allows.")
    update(db, "guests", guest_id, fields)
    return {"ok": True}


@router.delete("/events/{event_id}/guests/{guest_id}")
def remove_guest(event_id: UUID, guest_id: UUID, db: DB, user: User):
    hosted(db, user["id"], event_id)
    db.execute("delete from guests where id = %s and event_id = %s", (guest_id, event_id))
    return {"ok": True}


class SendIn(BaseModel):
    purpose: Literal["invite", "reminder"]
    channels: list[Literal["email", "sms"]] = Field(min_length=1, max_length=2)
    guest_ids: list[UUID] | None = None


@router.post("/events/{event_id}/send")
def send_invites(event_id: UUID, body: SendIn, db: DB, user: User):
    event = hosted(db, user["id"], event_id)
    if event["status"] != "published":
        raise HTTPException(409, "Publish the event before sending.")
    rate_limit(f"send:{event_id}", 10, 3600)
    key = f"invite:{event_id}:{event['revision']}" if body.purpose == "invite" else f"reminder:{event_id}"
    return message_guests(db, event, body.purpose, body.channels, key,
                          only_unanswered=body.purpose == "reminder", guest_ids=body.guest_ids)


class DesignIn(BaseModel):
    approve: bool
    note: str = Field("", max_length=1000)


@router.post("/events/{event_id}/design")
def answer_proof(event_id: UUID, body: DesignIn, db: DB, user: User):
    event = hosted(db, user["id"], event_id)
    design = found(one(db, "select * from design_requests where event_id = %s for update", event_id))
    if design["status"] not in ("proof_ready", "approved"):
        raise HTTPException(409, "There is no proof waiting for you.")
    if body.approve:
        update(db, "design_requests", design["id"], {"status": "approved", "approved_hash": proof_hash(event)})
    else:
        if design["revisions_used"] >= design["revisions_allowed"]:
            raise HTTPException(409, "All included revisions are used. Contact us to agree another.")
        update(db, "design_requests", design["id"], {
            "status": "changes", "change_note": body.note, "approved_hash": None,
            "revisions_used": design["revisions_used"] + 1,
        })
    return {"ok": True}


# Guest side. No account needed.

def invitation(db, token: str, *, lock: bool = False) -> tuple[dict, dict | None]:
    """(event, party) for a guest link, (event, None) for the shared link, neutral 404 otherwise."""
    suffix = "for update" if lock else ""
    guest = one(db, f"select * from guests where token = %s {suffix}", token)
    event = one(db, f"select * from events where {'id' if guest else 'share_token'} = %s {suffix}",
                guest["event_id"] if guest else token)
    if not event or event["status"] == "draft":
        raise HTTPException(404, "This invitation is not available.")
    return event, guest


def event_today(event: dict) -> date:
    return datetime.now(ZoneInfo(event["timezone"])).date()


def public_view(db, event: dict, guest: dict | None) -> dict:
    theme = one(db, "select theme from templates where id = %s", event["template_id"])["theme"]
    return {
        **{k: event[k] for k in ("title", "host_name", "starts_at", "timezone", "location", "description",
                                 "deadline", "status", "open_rsvp")},
        "theme": theme,
        "closed": event["status"] != "published" or event_today(event) > event["deadline"],
        "max_party": guest["max_party"] if guest else event["max_party"],
        "party": guest and {k: guest[k] for k in ("name", "response", "adults", "children", "note", "email_ok",
                                                   "sms_ok")},
    }


@router.get("/rsvp/{token}")
def read_invitation(token: str, db: DB):
    return public_view(db, *invitation(db, token))


class Rsvp(BaseModel):
    response: Literal["attending", "declined"]
    adults: int = Field(0, ge=0, le=20)
    children: int = Field(0, ge=0, le=20)
    note: str = Field("", max_length=300)
    name: str | None = Field(None, min_length=1, max_length=80)
    client_key: str | None = Field(None, min_length=8, max_length=80)


@router.put("/rsvp/{token}")
def answer_invitation(token: str, body: Rsvp, request: Request, db: DB):
    rate_limit(f"rsvp:{client_ip(request)}", 60)
    event, guest = invitation(db, token, lock=True)
    if event["status"] == "cancelled":
        raise HTTPException(409, "This event was cancelled.")
    if event_today(event) > event["deadline"]:
        raise HTTPException(409, "The RSVP deadline has passed. Contact the host.")
    adults, children = (body.adults, body.children) if body.response == "attending" else (0, 0)
    limit = guest["max_party"] if guest else event["max_party"]
    if body.response == "attending" and not 1 <= adults + children <= limit:
        raise HTTPException(422, f"Choose between 1 and {limit} people.")
    if not guest:
        if not event["open_rsvp"]:
            raise HTTPException(403, "This invitation is by name. Ask the host for your personal link.")
        if not body.name or not body.client_key:
            raise HTTPException(422, "Add your name to reply.")
        key = f"{event['id']}:{body.client_key}"
        guest = one(db, "select * from guests where client_key = %s for update", key)
        if not guest:
            if one(db, "select count(*) as n from guests where event_id = %s", event["id"])["n"] >= 300:
                raise HTTPException(409, "The guest list is full.")
            guest = one(db, "insert into guests (event_id, name, token, client_key, max_party)"
                            " values (%s, %s, %s, %s, %s) returning *",
                        event["id"], body.name, new_token(), key, event["max_party"])
    db.execute("update guests set response = %s, adults = %s, children = %s, note = %s, responded_at = now()"
               " where id = %s", (body.response, adults, children, body.note, guest["id"]))
    summary = f"{adults} adults, {children} children" if body.response == "attending" else "Cannot make it"
    notify(db, event["host_id"], "rsvp", f"{guest['name']} replied", summary, f"/events/{event['id']}",
           f"rsvp:{guest['id']}:{body.response}:{adults}:{children}")
    return {"edit_token": guest["token"], "response": body.response, "adults": adults, "children": children}


class Preferences(BaseModel):
    email_ok: bool
    sms_ok: bool
    phone: str | None = Field(None, pattern=PHONE)


@router.put("/rsvp/{token}/preferences")
def preferences(token: str, body: Preferences, db: DB):
    """Opt in or out from the guest's own link. An opt-out also covers sends already queued."""
    _, guest = invitation(db, token, lock=True)
    if not guest:
        raise HTTPException(403, "Open your personal link to change message settings.")
    # A guest can add a missing number but not swap one in. A real SMS provider must also confirm it by text.
    phone = guest["phone"] or body.phone
    if body.sms_ok and not phone:
        raise HTTPException(422, "Add a phone number to receive texts.")
    update(db, "guests", guest["id"], {"email_ok": body.email_ok, "sms_ok": body.sms_ok, "phone": phone})
    for channel, allowed, address in (("email", body.email_ok, guest["email"]), ("sms", body.sms_ok, phone)):
        if not address:
            continue
        if allowed:
            # Removes only this link's opt-out; the address stays blocked while any other row remains.
            db.execute("delete from suppressions where channel = %s and recipient = %s and source_guest = %s",
                       (channel, address.lower(), guest["id"]))
        else:
            db.execute("insert into suppressions (channel, recipient, source_guest) values (%s, %s, %s)"
                       " on conflict do nothing", (channel, address.lower(), guest["id"]))
    return {"ok": True}
