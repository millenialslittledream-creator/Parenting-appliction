"""F01 accounts, profiles and the partner link. F03 pause and transitions."""
import os
from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .core import (COOKIE, DB, EMAIL_PATTERN, MaybeUser, Today, User, check_revision, client_ip, digest, found,
                   household, many, new_token, one, partner_of, rate_limit, send, update)
from .stages import stage_of, validate_dates

router = APIRouter()

SESSION_DAYS = 30
INVITE_DAYS = 7


class Enter(BaseModel):
    email: str = Field(pattern=EMAIL_PATTERN, max_length=200)
    name: str | None = Field(None, min_length=1, max_length=80)


@router.post("/auth/enter")
def enter(body: Enter, request: Request, response: Response, db: DB):
    """Email-only sign in, with no proof the caller owns the address (owner's choice for the preview).
    Off unless PASSWORDLESS_LOGIN=on. Real authentication replaces this endpoint before real families."""
    if os.environ.get("PASSWORDLESS_LOGIN") != "on":
        raise HTTPException(503, "Sign-in is turned off on this site.")
    email = body.email.strip().lower()
    rate_limit(f"enter:{client_ip(request)}", 30)
    rate_limit(f"enter-email:{email}", 10)
    user = one(db, "select * from users where email = %s", email)
    if not user:
        if not body.name:
            raise HTTPException(422, "Tell us your name to create an account.")
        user = one(db, "insert into users (email, name) values (%s, %s) returning *", email, body.name.strip())
    token = new_token()
    db.execute(
        "insert into sessions (token_hash, user_id, expires_at) values (%s, %s, now() + make_interval(days => %s))",
        (digest(token), user["id"], SESSION_DAYS),
    )
    secure = request.url.hostname not in ("localhost", "127.0.0.1", "testserver")
    response.set_cookie(COOKIE, token, max_age=SESSION_DAYS * 86400, httponly=True, samesite="lax", secure=secure)
    return {"id": user["id"], "name": user["name"], "email": user["email"]}


@router.post("/auth/logout")
def logout(response: Response, db: DB, user: User):
    db.execute("delete from sessions where token_hash = %s", (user["token_hash"],))
    response.delete_cookie(COOKIE)
    return {"ok": True}


def visible_profiles(db, user_id, on: date) -> list[dict]:
    rows = many(db, "select * from profiles where owner_id = any(%s) order by created_at", household(db, user_id))
    return [{**p, "mine": p["owner_id"] == user_id, **{"stage_info": stage_of(p, on)}} for p in rows]


@router.get("/me")
def me(db: DB, user: MaybeUser, on: Today):
    if not user:
        return {"user": None}
    link_id, partner_id = partner_of(db, user["id"])
    partner = one(db, "select name, email from users where id = %s", partner_id) if partner_id else None
    return {
        "user": {k: user[k] for k in ("id", "email", "name", "perspective", "interests", "email_opt_in")},
        "partner": partner,
        "profiles": visible_profiles(db, user["id"], on),
        "invites_sent": many(
            db,
            "select id, email, expires_at, case when accepted_at is not null then 'accepted'"
            " when revoked_at is not null then 'revoked' when expires_at < now() then 'expired'"
            " else 'pending' end as status from invites where inviter_id = %s order by created_at desc limit 5",
            user["id"],
        ),
        "staff_roles": [r["role"] for r in many(db, "select role from staff_roles where user_id = %s", user["id"])],
        "staff_unlocked": user["staff_unlocked"],
    }


class MePatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=80)
    perspective: Literal["mom", "dad", "partner", "parent"] | None = None
    interests: list[str] | None = Field(None, max_length=12)
    email_opt_in: bool | None = None


@router.patch("/me")
def patch_me(body: MePatch, db: DB, user: User):
    update(db, "users", user["id"], body.model_dump(exclude_none=True))
    return {"ok": True}


def others_records_on(db, owner_id) -> int:
    return one(
        db,
        "select count(*) as n from records r join profiles p on p.id = r.profile_id"
        " where p.owner_id = %s and r.owner_id <> %s",
        owner_id, owner_id,
    )["n"]


@router.get("/me/deletion-preview")
def deletion_preview(db: DB, user: User):
    counts = one(
        db,
        "select (select count(*) from profiles where owner_id = %(u)s) as profiles,"
        " (select count(*) from records where owner_id = %(u)s) as records,"
        " (select count(*) from tasks where owner_id = %(u)s) as tasks,"
        " (select count(*) from events where host_id = %(u)s) as events,"
        " (select count(*) from orders where user_id = %(u)s) as orders_kept".replace("%(u)s", "%s"),
        *[user["id"]] * 5,
    )
    return {**counts, "blocked_by_other_records": others_records_on(db, user["id"])}


class DeleteMe(BaseModel):
    confirm_email: str


@router.post("/me/delete")
def delete_me(body: DeleteMe, response: Response, db: DB, user: User):
    if body.confirm_email.strip().lower() != user["email"]:
        raise HTTPException(422, "Type your email exactly to confirm deletion.")
    if others_records_on(db, user["id"]):
        raise HTTPException(409, "Your partner has records on a profile you own. Unlink first, so they keep their"
                                 " own copy, then delete.")
    # Orders stay as transaction records without the account. Everything else cascades.
    db.execute("delete from users where id = %s", (user["id"],))
    response.delete_cookie(COOKIE)
    return {"ok": True}


class ProfileIn(BaseModel):
    kind: Literal["pregnancy", "child"]
    name: str = Field(min_length=1, max_length=60)
    due_date: date | None = None
    birth_date: date | None = None


@router.post("/profiles")
def create_profile(body: ProfileIn, db: DB, user: User, on: Today):
    validate_dates(body.kind, body.due_date, body.birth_date, on)
    return one(
        db,
        "insert into profiles (owner_id, kind, name, due_date, birth_date) values (%s, %s, %s, %s, %s) returning *",
        user["id"], body.kind, body.name, body.due_date, body.birth_date,
    )


def visible_profile(db, user_id, profile_id: UUID) -> dict:
    """A profile owned by the adult or their linked partner, locked for writing."""
    return found(one(db, "select * from profiles where id = %s and owner_id = any(%s) for update",
                     profile_id, household(db, user_id)), "Profile not found.")


class ProfilePatch(BaseModel):
    revision: int
    name: str | None = Field(None, min_length=1, max_length=60)
    due_date: date | None = None
    birth_date: date | None = None
    status: Literal["active", "paused", "ended"] | None = None


@router.patch("/profiles/{profile_id}")
def patch_profile(profile_id: UUID, body: ProfilePatch, db: DB, user: User, on: Today):
    profile = visible_profile(db, user["id"], profile_id)
    check_revision(profile, body.revision)
    fields = body.model_dump(exclude_unset=True, exclude={"revision"})
    validate_dates(profile["kind"], fields.get("due_date"), fields.get("birth_date"), on)
    update(db, "profiles", profile_id, {k: v for k, v in fields.items() if v is not None}, bump=True)
    return {"ok": True}


class Transition(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    birth_date: date
    revision: int


@router.post("/profiles/{profile_id}/transition")
def transition(profile_id: UUID, body: Transition, db: DB, user: User, on: Today):
    """An adult confirms a birth. A passed due date never does this on its own."""
    profile = visible_profile(db, user["id"], profile_id)
    check_revision(profile, body.revision)
    if profile["kind"] != "pregnancy" or profile["status"] == "transitioned":
        raise HTTPException(409, "Only a current pregnancy can become a child profile.")
    validate_dates("child", None, body.birth_date, on)
    update(db, "profiles", profile_id, {"status": "transitioned"}, bump=True)
    return one(
        db,
        "insert into profiles (owner_id, kind, name, birth_date) values (%s, 'child', %s, %s) returning *",
        profile["owner_id"], body.name, body.birth_date,
    )


@router.delete("/profiles/{profile_id}")
def delete_profile(profile_id: UUID, db: DB, user: User):
    found(one(db, "select 1 from profiles where id = %s and owner_id = %s for update", profile_id, user["id"]),
          "Only the person who created this profile can delete it.")
    if one(db, "select 1 from records where profile_id = %s and owner_id <> %s", profile_id, user["id"]):
        raise HTTPException(409, "Your partner has records on this profile. They need to remove them first.")
    db.execute("delete from profiles where id = %s", (profile_id,))
    return {"ok": True}


class InviteIn(BaseModel):
    email: str = Field(pattern=EMAIL_PATTERN, max_length=200)


@router.post("/invites")
def create_invite(body: InviteIn, db: DB, user: User):
    rate_limit(f"invite:{user['id']}", 10)
    email = body.email.strip().lower()
    if email == user["email"]:
        raise HTTPException(422, "Invite your partner's email, not your own.")
    if partner_of(db, user["id"])[0]:
        raise HTTPException(409, "You already have a linked partner.")
    # Resending replaces the old link.
    db.execute("update invites set revoked_at = now() where inviter_id = %s and accepted_at is null"
               " and revoked_at is null", (user["id"],))
    token = new_token()
    invite = one(
        db,
        "insert into invites (inviter_id, email, token_hash, expires_at)"
        " values (%s, %s, %s, now() + make_interval(days => %s)) returning id",
        user["id"], email, digest(token), INVITE_DAYS,
    )
    path = f"/invite/{token}"
    send(db, "email", email, "account", f"{user['name']} invited you to Little Dream",
         f"Open {path} to see what linking shares. The link works for {INVITE_DAYS} days.", f"invite:{invite['id']}")
    return {"id": invite["id"], "path": path}


@router.delete("/invites/{invite_id}")
def revoke_invite(invite_id: UUID, db: DB, user: User):
    db.execute("update invites set revoked_at = now() where id = %s and inviter_id = %s and accepted_at is null",
               (invite_id, user["id"]))
    return {"ok": True}


def invite_state(db, token: str) -> tuple[dict | None, str]:
    row = one(
        db,
        "select i.*, u.name as inviter_name, i.expires_at < now() as expired from invites i"
        " join users u on u.id = i.inviter_id where token_hash = %s for update of i",
        digest(token),
    )
    if not row:
        return None, "invalid"
    for state, hit in (("accepted", row["accepted_at"]), ("revoked", row["revoked_at"]), ("expired", row["expired"])):
        if hit:
            return row, state
    return row, "pending"


@router.get("/invites/{token}")
def read_invite(token: str, db: DB, user: MaybeUser):
    row, state = invite_state(db, token)
    if not row:
        return {"state": state}
    name, domain = row["email"].split("@")
    matches = bool(user and user["email"] == row["email"])
    if state == "pending" and user and partner_of(db, user["id"])[0]:
        state = "already_linked"
    return {"state": state, "inviter_name": row["inviter_name"], "email_hint": f"{name[0]}***@{domain}",
            "email_matches": matches}


@router.post("/invites/{token}/accept")
def accept_invite(token: str, db: DB, user: User):
    row, state = invite_state(db, token)
    if state != "pending":
        raise HTTPException(409, f"This invitation is {state}.")
    if row["email"] != user["email"]:
        raise HTTPException(403, "Sign in with the email address that was invited.")
    if partner_of(db, user["id"])[0] or partner_of(db, row["inviter_id"])[0]:
        raise HTTPException(409, "One of you is already linked to a partner.")
    db.execute("insert into partner_links (user_a, user_b) values (%s, %s)", (row["inviter_id"], user["id"]))
    db.execute("update invites set accepted_at = now() where id = %s", (row["id"],))
    return {"ok": True}


@router.get("/family/unlink-preview")
def unlink_preview(db: DB, user: User):
    link_id, partner_id = partner_of(db, user["id"])
    if not link_id:
        raise HTTPException(409, "You have no linked partner.")
    counts = one(
        db,
        "select (select count(*) from tasks where owner_id = %s) as tasks_you_keep,"
        " (select count(*) from tasks where owner_id = %s) as tasks_you_lose,"
        " (select count(*) from records where owner_id = %s and shared_link_id = %s) as records_you_stop_sharing,"
        " (select count(*) from records where owner_id = %s and shared_link_id = %s) as records_you_lose_access_to",
        user["id"], partner_id, user["id"], link_id, partner_id, link_id,
    )
    return counts


def keep_records_on_own_profiles(db, creator_id, other_id):
    """A record stays with its creator. Give the creator a copy of any profile they were writing on,
    so nothing keeps pointing across the two accounts after unlinking."""
    for row in many(db, "select distinct p.id from records r join profiles p on p.id = r.profile_id"
                        " where r.owner_id = %s and p.owner_id = %s", creator_id, other_id):
        copy = one(db, "insert into profiles (owner_id, kind, name, due_date, birth_date, status)"
                       " select %s, kind, name, due_date, birth_date, status from profiles where id = %s returning id",
                   creator_id, row["id"])
        db.execute("update records set profile_id = %s where profile_id = %s and owner_id = %s",
                   (copy["id"], row["id"], creator_id))


@router.post("/family/unlink")
def unlink(db: DB, user: User):
    link_id, partner_id = partner_of(db, user["id"])
    if not link_id:
        raise HTTPException(409, "You have no linked partner.")
    keep_records_on_own_profiles(db, user["id"], partner_id)
    keep_records_on_own_profiles(db, partner_id, user["id"])
    db.execute("update records set shared_link_id = null, revision = revision + 1 where shared_link_id = %s",
               (link_id,))
    # A task keeps its creator. Drop its pointer to a profile that creator can no longer see.
    db.execute("update tasks t set profile_id = null from profiles p, partner_links l"
               " where l.id = %s and t.profile_id = p.id and t.owner_id <> p.owner_id"
               " and t.owner_id in (l.user_a, l.user_b) and p.owner_id in (l.user_a, l.user_b)", (link_id,))
    db.execute("update partner_links set ended_at = now() where id = %s", (link_id,))
    return {"ok": True}
