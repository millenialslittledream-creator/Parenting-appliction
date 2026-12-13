"""F04 Learn and the editorial desk. Readers only ever see the `published` snapshot."""
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from .core import DB, audit, check_revision, found, many, one, update
from .staffauth import require

router = APIRouter()

PUBLIC = "slug, published"


def card(row: dict) -> dict:
    snapshot = row["published"]
    return {"slug": row["slug"], **{k: snapshot[k] for k in (
        "title", "summary", "topic", "format", "perspective", "stage", "from_point", "to_point")}}


@router.get("/guides")
def guides(db: DB, stage: str | None = None, point: int | None = None, topic: str | None = None,
           format: str | None = None, perspective: str | None = None, q: str | None = None):
    where, params = ["published is not null"], []
    if stage:
        where.append("published->>'stage' = %s"), params.append(stage)
    if point is not None:
        where.append("%s between (published->>'from_point')::int and (published->>'to_point')::int")
        params.append(point)
    for key, value in (("topic", topic), ("format", format)):
        if value:
            where.append(f"published->>'{key}' = %s"), params.append(value)
    if perspective in ("mom", "dad"):
        where.append("published->>'perspective' in ('all', %s)"), params.append(perspective)
    if q:
        where.append("to_tsvector('english', concat_ws(' ', published->>'title', published->>'summary',"
                     " published->>'body', published->>'topic')) @@ websearch_to_tsquery('english', %s)")
        params.append(q[:100])
    rows = many(db, f"select {PUBLIC} from content where {' and '.join(where)}"
                    " order by published->>'stage' desc, (published->>'from_point')::int, slug limit 100", *params)
    topics = many(db, "select distinct published->>'topic' as topic from content where published is not null"
                      " order by 1")
    return {"items": [card(r) for r in rows], "topics": [t["topic"] for t in topics]}


@router.get("/guides/{slug}")
def guide(slug: str, db: DB):
    row = found(one(db, "select slug, published, status, replacement_slug from content where slug = %s", slug))
    if not row["published"]:
        if row["status"] == "withdrawn":
            return {"withdrawn": True, "replacement_slug": row["replacement_slug"]}
        raise HTTPException(404, "Not found.")
    return {"slug": row["slug"], **row["published"]}


class ContentIn(BaseModel):
    slug: str = Field(pattern=r"^[a-z0-9-]{3,60}$")
    stage: Literal["pregnancy", "child"]
    from_point: int = Field(ge=0, le=59)
    to_point: int = Field(ge=0, le=59)
    topic: str = Field(min_length=1, max_length=40)
    format: Literal["guide", "checklist", "video", "tutorial", "qa"] = "guide"
    perspective: Literal["all", "mom", "dad"] = "all"
    title: str = Field(min_length=3, max_length=140)
    summary: str = Field(min_length=3, max_length=300)
    body: str = Field(min_length=10, max_length=20000)
    author: str = Field(min_length=1, max_length=80)
    sources: str = Field("", max_length=2000)
    suggested_task: str | None = Field(None, max_length=160)


@router.get("/staff/content")
def staff_content(db: DB, staff: dict = require("editor", "reviewer")):
    return many(db, "select id, slug, title, summary, body, stage, from_point, to_point, topic, format, perspective,"
                    " author, sources, suggested_task, status, review_note, reviewer, reviewed_on, revision,"
                    " published is not null as live from content order by status = 'published', updated_at desc")


def log(db, row_id, revision: int, action: str, actor, note: str | None = None):
    db.execute("insert into content_log (content_id, revision, action, actor_id, note) values (%s, %s, %s, %s, %s)",
               (row_id, revision, action, actor, note))


@router.post("/staff/content")
def create_content(body: ContentIn, db: DB, staff: dict = require("editor")):
    if body.to_point < body.from_point:
        raise HTTPException(422, "The end of the range is before its start.")
    if one(db, "select 1 from content where slug = %s", body.slug):
        raise HTTPException(409, "That address is already used.")
    data = body.model_dump()
    columns = ", ".join(data)
    row = one(db, f"insert into content ({columns}) values ({', '.join(['%s'] * len(data))}) returning id",
              *data.values())
    log(db, row["id"], 1, "drafted", staff["id"])
    return row


def locked(db, content_id: UUID, revision: int) -> dict:
    row = found(one(db, "select * from content where id = %s for update", content_id))
    check_revision(row, revision)
    return row


class ContentEdit(ContentIn):
    revision: int


@router.put("/staff/content/{content_id}")
def edit_content(content_id: UUID, body: ContentEdit, db: DB, staff: dict = require("editor")):
    row = locked(db, content_id, body.revision)
    if body.to_point < body.from_point:
        raise HTTPException(422, "The end of the range is before its start.")
    # Any edit is a new draft that needs fresh review. The live snapshot stays up meanwhile.
    update(db, "content", content_id, {**body.model_dump(exclude={"revision", "slug"}), "status": "draft",
                                       "reviewer": None, "reviewed_on": None, "review_note": None}, bump=True)
    log(db, content_id, row["revision"] + 1, "edited", staff["id"])
    return {"revision": row["revision"] + 1}


class Step(BaseModel):
    revision: int


@router.post("/staff/content/{content_id}/submit")
def submit(content_id: UUID, body: Step, db: DB, staff: dict = require("editor")):
    row = locked(db, content_id, body.revision)
    if row["status"] not in ("draft", "changes_requested"):
        raise HTTPException(409, "Only a draft can be sent for review.")
    update(db, "content", content_id, {"status": "in_review"})
    log(db, content_id, row["revision"], "review_requested", staff["id"])
    return {"ok": True}


class Review(Step):
    approve: bool
    note: str = Field("", max_length=1000)


@router.post("/staff/content/{content_id}/review")
def review(content_id: UUID, body: Review, db: DB, staff: dict = require("reviewer", owner_ok=False)):
    row = locked(db, content_id, body.revision)
    if row["status"] != "in_review":
        raise HTTPException(409, "This revision is not waiting for review.")
    if one(db, "select 1 from content_log where content_id = %s and actor_id = %s"
               " and (action in ('drafted', 'edited') or (action = 'review_requested' and revision = %s))",
           content_id, staff["id"], row["revision"]):
        raise HTTPException(403, "Someone who has not written any of this article has to review it.")
    status = "approved" if body.approve else "changes_requested"
    db.execute("update content set status = %s, review_note = %s, reviewer = case when %s then %s end,"
               " reviewed_on = case when %s then current_date end where id = %s",
               (status, body.note, body.approve, staff["name"], body.approve, content_id))
    log(db, content_id, row["revision"], status, staff["id"], body.note)
    return {"status": status}


SNAPSHOT = ("title", "summary", "body", "author", "reviewer", "reviewed_on", "sources", "topic", "format",
            "perspective", "stage", "from_point", "to_point", "suggested_task", "revision")


@router.post("/staff/content/{content_id}/publish")
def publish(content_id: UUID, body: Step, db: DB, staff: dict = require()):
    row = locked(db, content_id, body.revision)
    if row["status"] != "approved":
        raise HTTPException(409, "A reviewer has to approve this exact revision before it can be published.")
    snapshot = {k: str(row[k]) if k == "reviewed_on" else row[k] for k in SNAPSHOT}
    update(db, "content", content_id, {"status": "published", "published": Jsonb(snapshot),
                                       "replacement_slug": None})
    log(db, content_id, row["revision"], "published", staff["id"])
    audit(db, staff["id"], "publish", "content", content_id)
    return {"ok": True}


class Withdraw(Step):
    replacement_slug: str | None = None


@router.post("/staff/content/{content_id}/withdraw")
def withdraw(content_id: UUID, body: Withdraw, db: DB, staff: dict = require()):
    row = locked(db, content_id, body.revision)
    if body.replacement_slug and not one(
            db, "select 1 from content where slug = %s and published is not null", body.replacement_slug):
        raise HTTPException(422, "The replacement must be a published guide.")
    update(db, "content", content_id, {"status": "withdrawn", "published": None,
                                       "replacement_slug": body.replacement_slug})
    log(db, content_id, row["revision"], "withdrawn", staff["id"])
    audit(db, staff["id"], "withdraw", "content", content_id)
    return {"ok": True}
