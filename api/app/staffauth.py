"""Staff access. Because family sign-in has no password, staff also need STAFF_CODE (env)."""
import os
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from .core import DB, User, audit, client_ip, many, one, rate_limit

router = APIRouter()


def roles_of(db, user_id) -> set[str]:
    return {r["role"] for r in many(db, "select role from staff_roles where user_id = %s", user_id)}


def require(*roles: str, owner_ok: bool = True):
    """Dependency: an unlocked staff session holding one of `roles` (the owner passes unless told otherwise)."""
    allowed = {*roles, *({"owner"} if owner_ok else set())}

    def check(db: DB, user: User) -> dict:
        have = roles_of(db, user["id"]) if user["staff_unlocked"] else set()
        if not have & allowed:
            raise HTTPException(403, "You don't have access to this staff area.")
        return {**user, "roles": have}

    return Depends(check)


class Unlock(BaseModel):
    code: str


@router.post("/staff/unlock")
def unlock(body: Unlock, request: Request, db: DB, user: User):
    rate_limit(f"staff:{client_ip(request)}", 8)
    rate_limit(f"staff-user:{user['id']}", 8)
    expected = os.environ.get("STAFF_CODE", "")
    if not expected:
        raise HTTPException(503, "The staff console is turned off on this site.")
    if not secrets.compare_digest(body.code.encode(), expected.encode()):
        raise HTTPException(403, "That staff code is not right.")
    if not one(db, "select 1 from staff_roles where role = 'owner'"):
        # The first person who knows the code becomes the owner.
        db.execute("insert into staff_roles (user_id, role) values (%s, 'owner')", (user["id"],))
        audit(db, user["id"], "bootstrap_owner", "user", user["id"])
    roles = roles_of(db, user["id"])
    if not roles:
        raise HTTPException(403, "Ask the owner to give your account a staff role first.")
    db.execute("update sessions set staff_unlocked = true where token_hash = %s", (user["token_hash"],))
    return {"roles": sorted(roles)}
