"""F02 and F05: task conflicts, private-by-default records, share, hide, stale forms (AT-02, AT-04)."""
from datetime import timedelta

from conftest import TODAY, Adult, link


def household():
    ana, ben = Adult("ana@x.com", "Ana"), Adult("ben@x.com", "Ben")
    link(ana, ben)
    return ana, ben, ana.child()


def test_tasks_are_shared_and_stale_updates_conflict():
    ana, ben, child = household()
    task = ana.post("/tasks", {"title": "Pack bag", "profile_id": child["id"]})
    assert [t["title"] for t in ben.get("/tasks")] == ["Pack bag"]
    ben.patch(f"/tasks/{task['id']}", {"revision": 1, "done": True})
    ana.patch(f"/tasks/{task['id']}", {"revision": 1, "done": False}, status=409)
    assert ana.get("/tasks")[0]["done_by_name"] == "Ben"
    ben.delete(f"/tasks/{task['id']}", status=404)
    Adult("eve@x.com").patch(f"/tasks/{task['id']}", {"revision": 2, "done": False}, status=404)


def test_record_private_share_edit_hide_and_owner_only_delete():
    ana, ben, child = household()
    body = {"profile_id": child["id"], "kind": "dose", "title": "Sample vaccine", "on_date": str(TODAY)}
    rec = ana.post("/records", body)
    other = ana.post("/records", {**body, "title": "Second"})
    path = f"/records/{rec['id']}"

    assert ben.get("/records") == []
    ben.patch(path, {"revision": 1, "title": "hack"}, status=404)
    ben.put(f"{path}/share", status=404)

    ana.put(f"{path}/share")
    assert [r["title"] for r in ben.get("/records")] == ["Sample vaccine"]  # the second stays hidden
    ben.patch(path, {"revision": 1, "title": "Corrected"})
    ana.patch(path, {"revision": 1, "title": "Stale"}, status=409)
    ben.delete(path, status=404)
    ben.delete(f"{path}/share", status=404)

    ana.delete(f"{path}/share")
    assert ben.get("/records") == []
    ben.patch(path, {"revision": 3, "title": "Old form"}, status=404)
    ana.delete(f"/records/{other['id']}")
    assert [r["title"] for r in ana.get("/records")] == ["Corrected"]


def test_future_dose_rejected_and_unlink_revokes_sharing_even_after_relink():
    ana, ben, child = household()
    body = {"profile_id": child["id"], "kind": "dose", "title": "V"}
    ana.post("/records", {**body, "on_date": str(TODAY + timedelta(days=1))}, status=422)
    rec = ana.post("/records", body)
    ana.put(f"/records/{rec['id']}/share")
    assert ana.get("/family/unlink-preview")["records_you_stop_sharing"] == 1
    ben.post("/family/unlink")
    assert ben.get("/records") == []
    link(ana, ben)
    assert ben.get("/records") == []


def test_after_unlink_each_adult_keeps_records_on_their_own_profile_copy():
    ana, ben, child = household()
    ben.post("/records", {"profile_id": child["id"], "kind": "milestone", "title": "Waved"})
    ana.post("/family/unlink")
    ana.patch(f"/profiles/{child['id']}", {"revision": 1, "name": "Renamed later"})
    assert [(r["title"], r["profile_name"]) for r in ben.get("/records")] == [("Waved", "Maya")]
    assert ben.get("/me")["profiles"][0]["id"] != child["id"]
    ana.delete(f"/profiles/{child['id']}")
    assert len(ben.get("/records")) == 1


def test_profile_with_partner_records_cannot_be_deleted():
    ana, ben, child = household()
    ben.post("/records", {"profile_id": child["id"], "kind": "milestone", "title": "Waved"})
    ana.delete(f"/profiles/{child['id']}", status=409)
    ana.post("/me/delete", {"confirm_email": "ana@x.com"}, status=409)
