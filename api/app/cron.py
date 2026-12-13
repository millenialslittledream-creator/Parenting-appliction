"""Daily job (vercel.json). Every send has a dedupe key, so running it again does nothing new."""
import os
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException

from .core import DB, many, send, today
from .events import event_today, message_guests
from .home import due_reminders

router = APIRouter()


@router.get("/cron/reminders")
def reminders(db: DB, authorization: Annotated[str | None, Header()] = None):
    secret = os.environ.get("CRON_SECRET")
    if secret and authorization != f"Bearer {secret}":
        raise HTTPException(401, "Not allowed.")
    for event in many(db, "select * from events where status = 'published' and deadline >= current_date - 1"):
        # Unanswered parties get one nudge 48 hours before the deadline.
        if timedelta(0) <= event["deadline"] - event_today(event) <= timedelta(days=2):
            message_guests(db, event, "reminder", ["email", "sms"], f"reminder:{event['id']}", only_unanswered=True)
    on = today()
    for user in many(db, "select * from users where email_opt_in"):
        for item in due_reminders(db, user["id"], on):
            send(db, "email", user["email"], "reminder", "You have a reminder",
                 "Sign in to Little Dream to see it.", f"vax:{user['id']}:{item['profile_id']}:{item['key']}")
    return {"ok": True}
