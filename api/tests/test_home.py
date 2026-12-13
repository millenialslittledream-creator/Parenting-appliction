"""F03 home and alerts, F05 suggestions (AT-03, AT-04)."""
from datetime import timedelta

from conftest import TODAY, Adult


def keys(adult):
    return [r["key"] for r in adult.get("/notifications")["reminders"]]


def test_home_follows_the_selected_child():
    ana = Adult("ana@x.com")
    baby, toddler = ana.child("Baby", months=2), ana.child("Big", months=40)
    first = ana.get(f"/home?profile_id={baby['id']}")
    second = ana.get(f"/home?profile_id={toddler['id']}")
    assert first["guides"][0]["slug"] == "baby-0-5"
    assert second["guides"][0]["slug"] == "preschool-36-47"
    assert {r["key"] for r in first["reminders"]} == {"sample-ms-head", "sample-vax-child-b1"}
    ana.get("/home")
    stage_alerts = [n for n in ana.get("/notifications")["items"] if n["kind"] == "stage"]
    assert len(stage_alerts) == 2  # one per profile and stage, however often the page loads


def test_record_snooze_and_stop_each_change_only_that_item():
    ana = Adult("ana@x.com")
    child = ana.child(months=2)
    pid = child["id"]
    assert keys(ana) == ["sample-ms-head", "sample-vax-child-b1"]
    ana.post("/records", {"profile_id": pid, "kind": "dose", "title": "B1", "item_key": "sample-vax-child-b1"})
    assert keys(ana) == ["sample-ms-head"]
    ana.post("/reminders", {"profile_id": pid, "item_key": "sample-ms-head", "action": "snooze"})
    assert keys(ana) == []
    ana.post("/reminders", {"profile_id": pid, "item_key": "sample-ms-head", "action": "resume"})
    ana.post("/reminders", {"profile_id": pid, "item_key": "sample-ms-head", "action": "stop"})
    statuses = {s["key"]: s["status"] for s in ana.get(f"/progress/{pid}")["suggestions"]}
    assert statuses["sample-ms-head"] == "stopped"
    assert statuses["sample-vax-child-b1"] == "recorded"
    assert statuses["sample-vax-child-b2"] == "unknown"


def test_paused_pregnancy_and_five_year_old_get_no_prompts():
    ana = Adult("ana@x.com")
    preg = ana.post("/profiles", {"kind": "pregnancy", "name": "Baby",
                                  "due_date": str(TODAY + timedelta(days=60))})
    assert keys(ana) == ["sample-vax-preg-a"]
    ana.patch(f"/profiles/{preg['id']}", {"revision": 1, "status": "paused"})
    page = ana.get("/home")
    assert keys(ana) == [] and page["guides"] == [] and page["products"] == []
    big = ana.child("Five", months=61)
    record = ana.post("/records", {"profile_id": big["id"], "kind": "milestone", "title": "Rode a bike"})
    page = ana.get(f"/home?profile_id={big['id']}")
    assert page["reminders"] == [] and page["profile"]["stage_info"]["aged_out"] is True
    assert [r["id"] for r in ana.get(f"/progress/{big['id']}")["records"]] == [record["id"]]
