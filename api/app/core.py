"""Database, sessions, dates and the few helpers every feature shares."""
import hashlib
import os
import secrets
from datetime import date, datetime
from typing import Annotated
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import psycopg
from fastapi import Cookie, Depends, Header, HTTPException, Request
from psycopg import sql
from psycopg.rows import dict_row

COOKIE = "ld_session"
EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


def connect() -> psycopg.Connection:
    url = os.environ.get("DATABASE_URL")
    if not url:
        raise HTTPException(503, "The database is not configured yet.")
    # prepare_threshold=None: Supabase's transaction pooler cannot keep prepared statements.
    return psycopg.connect(url, row_factory=dict_row, prepare_threshold=None, connect_timeout=10)


def _db():
    """One transaction per request: commits on return, rolls back on any error."""
    with connect() as conn:
        conn.execute("set local search_path to parenting")
        yield conn


DB = Annotated[psycopg.Connection, Depends(_db, scope="function")]


def one(db, query: str, *params):
    return db.execute(query, params).fetchone()


def many(db, query: str, *params) -> list[dict]:
    return db.execute(query, params).fetchall()


def found(row, message: str = "Not found."):
    if not row:
        raise HTTPException(404, message)
    return row


def update(db, table: str, row_id, fields: dict, *, bump: bool = False):
    """Update the given columns. Column names come from our own request models."""
    parts = [sql.SQL("{} = {}").format(sql.Identifier(k), sql.Placeholder()) for k in fields]
    if bump:
        parts.append(sql.SQL("revision = revision + 1"))
    if not parts:
        return
    db.execute(
        sql.SQL("update {} set {} where id = %s").format(sql.Identifier(table), sql.SQL(", ").join(parts)),
        [*fields.values(), row_id],
    )


def check_revision(current: dict, expected: int):
    if current["revision"] != expected:
        raise HTTPException(409, "Someone else saved a change first. Review the latest version and try again.")


def new_token() -> str:
    return secrets.token_urlsafe(24)


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def maybe_user(db: DB, ld_session: Annotated[str | None, Cookie()] = None) -> dict | None:
    if not ld_session:
        return None
    return one(
        db,
        "select u.*, s.staff_unlocked, s.token_hash from sessions s join users u on u.id = s.user_id"
        " where s.token_hash = %s and s.expires_at > now()",
        digest(ld_session),
    )


def current_user(user: Annotated[dict | None, Depends(maybe_user)]) -> dict:
    if not user:
        raise HTTPException(401, "Please sign in to continue.")
    return user


MaybeUser = Annotated[dict | None, Depends(maybe_user)]
User = Annotated[dict, Depends(current_user)]


def partner_of(db, user_id: UUID) -> tuple[UUID | None, UUID | None]:
    """(link id, partner id) for the active link, or (None, None)."""
    row = one(
        db,
        "select id, case when user_a = %s then user_b else user_a end as partner_id"
        " from partner_links where ended_at is null and %s in (user_a, user_b)",
        user_id, user_id,
    )
    return (row["id"], row["partner_id"]) if row else (None, None)


def household(db, user_id: UUID) -> list[UUID]:
    """The signed-in adult plus their linked partner, if any."""
    _, partner = partner_of(db, user_id)
    return [user_id, partner] if partner else [user_id]


def today(x_timezone: Annotated[str | None, Header()] = None) -> date:
    """The visitor's calendar date. Due and birth dates are never shifted through UTC."""
    try:
        return datetime.now(ZoneInfo(x_timezone or "America/New_York")).date()
    except (ZoneInfoNotFoundError, ValueError):
        return datetime.now(ZoneInfo("America/New_York")).date()


Today = Annotated[date, Depends(today)]


def rate_limit(key: str, limit: int, window_seconds: int = 600):
    """Counted in its own transaction so rejected attempts still count."""
    with connect() as conn:
        row = conn.execute(
            "insert into parenting.rate_limits (key, window_start)"
            " values (%s, to_timestamp(floor(extract(epoch from now()) / %s) * %s))"
            " on conflict (key, window_start) do update set count = parenting.rate_limits.count + 1"
            " returning count",
            (key, window_seconds, window_seconds),
        ).fetchone()
    if row["count"] > limit:
        raise HTTPException(429, "Too many attempts. Please wait a few minutes.")


def client_ip(request: Request) -> str:
    # Vercel's edge overwrites x-real-ip. Anywhere else the caller controls that header, so ignore it.
    if os.environ.get("VERCEL") and request.headers.get("x-real-ip"):
        return request.headers["x-real-ip"]
    return request.client.host if request.client else "unknown"


def audit(db, actor_id, action: str, entity: str, entity_id):
    db.execute(
        "insert into audit (actor_id, action, entity, entity_id) values (%s, %s, %s, %s)",
        (actor_id, action, entity, str(entity_id)),
    )


def notify(db, user_id, kind: str, title: str, body: str = "", link: str | None = None, dedupe: str | None = None):
    db.execute(
        "insert into notifications (user_id, kind, title, body, link, dedupe_key)"
        " values (%s, %s, %s, %s, %s, %s) on conflict (dedupe_key) do nothing",
        (user_id, kind, title, body, link, dedupe),
    )


def send(db, channel: str, recipient: str, purpose: str, subject: str, body: str, dedupe: str, event_id=None) -> str:
    """Simulated delivery adapter. Records one attempt per dedupe key and honours opt-outs.
    Swap the status assignment for a provider call when one is chosen."""
    recipient = recipient.strip().lower()
    opted_out = one(db, "select 1 from suppressions where channel = %s and recipient = %s", channel, recipient)
    status = "suppressed" if opted_out else "sent"
    row = one(
        db,
        "insert into messages (channel, recipient, purpose, event_id, subject, body, status, dedupe_key)"
        " values (%s, %s, %s, %s, %s, %s, %s, %s) on conflict (dedupe_key) do nothing returning status",
        channel, recipient, purpose, event_id, subject, body, status, dedupe,
    )
    return row["status"] if row else "duplicate"
