"""F02 shared tasks and F05 milestone and dose records.

Tasks are visible to both linked adults. A record is private until its owner shares it:
`shared_link_id` holds the partner link it was shared on, so unlinking or re-linking revokes it.
"""
from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .core import DB, Today, User, check_revision, found, household, many, one, partner_of, update
from .family import visible_profile

router = APIRouter()


@router.get("/tasks")
def list_tasks(db: DB, user: User):
    return many(
        db,
        "select t.id, t.title, t.profile_id, t.content_id, t.done_at, t.revision, t.owner_id = %s as mine,"
        " p.name as profile_name, d.name as done_by_name, o.name as owner_name from tasks t"
        " left join profiles p on p.id = t.profile_id left join users d on d.id = t.done_by"
        " join users o on o.id = t.owner_id where t.owner_id = any(%s)"
        " order by t.done_at nulls first, t.created_at desc",
        user["id"], household(db, user["id"]),
    )


class TaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    profile_id: UUID | None = None
    content_id: UUID | None = None


@router.post("/tasks")
def create_task(body: TaskIn, db: DB, user: User):
    if body.profile_id:
        visible_profile(db, user["id"], body.profile_id)
    return one(
        db,
        "insert into tasks (owner_id, profile_id, content_id, title) values (%s, %s, %s, %s) returning *",
        user["id"], body.profile_id, body.content_id, body.title.strip(),
    )


class TaskPatch(BaseModel):
    revision: int
    done: bool | None = None
    title: str | None = Field(None, min_length=1, max_length=160)


@router.patch("/tasks/{task_id}")
def patch_task(task_id: UUID, body: TaskPatch, db: DB, user: User):
    task = found(one(db, "select * from tasks where id = %s and owner_id = any(%s) for update",
                     task_id, household(db, user["id"])))
    check_revision(task, body.revision)
    if body.title:
        update(db, "tasks", task_id, {"title": body.title})
    if body.done is not None:
        db.execute("update tasks set done_at = case when %s then now() end, done_by = %s where id = %s",
                   (body.done, user["id"] if body.done else None, task_id))
    update(db, "tasks", task_id, {}, bump=True)
    return one(db, "select * from tasks where id = %s", task_id)


@router.delete("/tasks/{task_id}")
def delete_task(task_id: UUID, db: DB, user: User):
    found(one(db, "delete from tasks where id = %s and owner_id = %s returning id", task_id, user["id"]),
          "Only the person who added this task can delete it.")
    return {"ok": True}


def visible_records(db, user_id, profile_id: UUID | None = None) -> list[dict]:
    """The only way records are read. Own records, plus ones shared on the current link."""
    link_id, partner_id = partner_of(db, user_id)
    rows = many(
        db,
        "select r.id, r.profile_id, r.kind, r.item_key, r.title, r.dose_label, r.on_date, r.note, r.revision,"
        " r.shared_link_id, r.owner_id, p.name as profile_name, o.name as owner_name, e.name as edited_by"
        " from records r join profiles p on p.id = r.profile_id join users o on o.id = r.owner_id"
        " left join users e on e.id = r.updated_by"
        " where (r.owner_id = %(me)s or (r.owner_id = %(partner)s and r.shared_link_id = %(link)s))"
        " and (%(profile)s::uuid is null or r.profile_id = %(profile)s)"
        " order by r.on_date desc nulls last, r.created_at desc"
        .replace("%(me)s", "%s").replace("%(partner)s", "%s").replace("%(link)s", "%s")
        .replace("%(profile)s", "%s"),
        user_id, partner_id, link_id, profile_id, profile_id,
    )
    for row in rows:
        row["mine"] = row.pop("owner_id") == user_id
        row["shared"] = bool(link_id) and row.pop("shared_link_id") == link_id
        row.pop("shared_link_id", None)
    return rows


@router.get("/records")
def list_records(db: DB, user: User, profile_id: UUID | None = None):
    return visible_records(db, user["id"], profile_id)


class RecordFields(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    dose_label: str | None = Field(None, max_length=40)
    on_date: date | None = None
    note: str | None = Field(None, max_length=500)


class RecordIn(RecordFields):
    profile_id: UUID
    kind: Literal["milestone", "dose"]
    item_key: str | None = Field(None, max_length=80)


def reject_future(on_date: date | None, on: date):
    if on_date and on_date > on:
        raise HTTPException(422, "The date cannot be in the future.")


@router.post("/records")
def create_record(body: RecordIn, db: DB, user: User, on: Today):
    visible_profile(db, user["id"], body.profile_id)
    reject_future(body.on_date, on)
    return one(
        db,
        "insert into records (owner_id, profile_id, kind, item_key, title, dose_label, on_date, note, updated_by)"
        " values (%s, %s, %s, %s, %s, %s, %s, %s, %s) returning id, revision",
        user["id"], body.profile_id, body.kind, body.item_key, body.title, body.dose_label, body.on_date,
        body.note, user["id"],
    )


def editable_record(db, user_id, record_id: UUID) -> dict:
    """Locked owner-or-grantee row. Anyone else gets a neutral 404."""
    link_id, _ = partner_of(db, user_id)
    return found(
        one(db, "select * from records where id = %s and (owner_id = %s or shared_link_id = %s) for update",
            record_id, user_id, link_id),
        "That record is no longer available.",
    )


class RecordPatch(RecordFields):
    revision: int


@router.patch("/records/{record_id}")
def patch_record(record_id: UUID, body: RecordPatch, db: DB, user: User, on: Today):
    record = editable_record(db, user["id"], record_id)
    check_revision(record, body.revision)
    reject_future(body.on_date, on)
    update(db, "records", record_id, {**body.model_dump(exclude={"revision"}), "updated_by": user["id"]}, bump=True)
    return {"revision": record["revision"] + 1}


def owned_record(db, user_id, record_id: UUID) -> dict:
    return found(one(db, "select * from records where id = %s and owner_id = %s for update", record_id, user_id),
                 "Only the person who created this record can do that.")


@router.put("/records/{record_id}/share")
def share_record(record_id: UUID, db: DB, user: User):
    owned_record(db, user["id"], record_id)
    link_id, _ = partner_of(db, user["id"])
    if not link_id:
        raise HTTPException(409, "Link a partner before sharing.")
    db.execute("update records set shared_link_id = %s where id = %s", (link_id, record_id))
    return {"audience": "Shared with partner"}


@router.delete("/records/{record_id}/share")
def hide_record(record_id: UUID, db: DB, user: User):
    owned_record(db, user["id"], record_id)
    # Bumping the revision makes a partner's already-open form stale.
    db.execute("update records set shared_link_id = null, revision = revision + 1 where id = %s", (record_id,))
    return {"audience": "Only you"}


@router.delete("/records/{record_id}")
def delete_record(record_id: UUID, db: DB, user: User):
    owned_record(db, user["id"], record_id)
    db.execute("delete from records where id = %s", (record_id,))
    return {"ok": True}
