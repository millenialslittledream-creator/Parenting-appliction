"""Pure date rules. `point` is a pregnancy week or a child's age in completed months."""
from datetime import date, timedelta

from fastapi import HTTPException


def pregnancy_week(due: date, on: date) -> int:
    return (280 - (due - on).days) // 7


def age_months(birth: date, on: date) -> int:
    return (on.year - birth.year) * 12 + on.month - birth.month - (on.day < birth.day)


def stage_of(profile: dict, on: date) -> dict:
    """What this profile is eligible for today. `eligible` is False when nothing targeted should show."""
    if profile["kind"] == "pregnancy":
        due = profile["due_date"]
        if not due:
            return {"stage": "pregnancy", "point": None, "label": "Pregnancy", "eligible": False}
        week = max(1, pregnancy_week(due, on))
        label = "Past the due date" if week > 40 else f"Week {week} of pregnancy"
        return {"stage": "pregnancy", "point": min(week, 40), "label": label,
                "eligible": profile["status"] == "active"}
    birth = profile["birth_date"]
    if not birth:
        return {"stage": "child", "point": None, "label": "Child", "eligible": False}
    months = age_months(birth, on)
    if months >= 60:
        return {"stage": "child", "point": None, "label": "Five or older", "eligible": False, "aged_out": True}
    label = f"{months} months old" if months < 24 else f"{months // 12} years old"
    return {"stage": "child", "point": months, "label": label, "eligible": profile["status"] == "active"}


def validate_dates(kind: str, due: date | None, birth: date | None, on: date):
    if kind == "pregnancy":
        if birth:
            raise HTTPException(422, "A pregnancy profile has a due date, not a birth date.")
        if due and not on - timedelta(days=42) <= due <= on + timedelta(days=294):
            raise HTTPException(422, "That due date is outside the supported range. Please check it.")
    else:
        if due:
            raise HTTPException(422, "A child profile has a birth date, not a due date.")
        if birth and birth > on:
            raise HTTPException(422, "A birth date cannot be in the future.")
        if birth and age_months(birth, on) >= 216:
            raise HTTPException(422, "Please check that birth date.")
