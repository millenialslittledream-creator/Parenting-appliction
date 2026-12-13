"""F01 and F03: accounts, profiles, partner link, pause, age-out (AT-01 to AT-03)."""
from datetime import date, timedelta

from app.stages import age_months, pregnancy_week, stage_of
from conftest import TODAY, Adult, link


def test_stage_rules_at_the_edges():
    assert pregnancy_week(date(2027, 1, 1) + timedelta(days=280), date(2027, 1, 1)) == 0
    assert age_months(date(2026, 1, 31), date(2026, 2, 28)) == 0
    child = {"kind": "child", "birth_date": date(2021, 6, 10), "status": "active"}
    assert stage_of(child, date(2026, 6, 9))["eligible"] is True
    assert stage_of(child, date(2026, 6, 10))["aged_out"] is True
    preg = {"kind": "pregnancy", "due_date": date(2026, 1, 1), "status": "active"}
    assert stage_of(preg, date(2026, 2, 1))["label"] == "Past the due date"


def test_sign_in_needs_name_once_and_guests_are_anonymous():
    guest = Adult()
    assert guest.get("/me") == {"user": None}
    guest.post("/profiles", {"kind": "child", "name": "x"}, status=401)
    guest.post("/auth/enter", {"email": "New@Example.com"}, status=422)
    guest.post("/auth/enter", {"email": "New@Example.com", "name": "Ari"})
    assert guest.get("/me")["user"]["email"] == "new@example.com"
    again = Adult()
    again.post("/auth/enter", {"email": "new@example.com"})
    assert again.get("/me")["user"]["name"] == "Ari"
    again.post("/auth/logout")
    assert again.get("/me") == {"user": None}


def test_email_only_sign_in_is_off_unless_switched_on(monkeypatch):
    monkeypatch.delenv("PASSWORDLESS_LOGIN")
    Adult().post("/auth/enter", {"email": "a@x.com", "name": "A"}, status=503)


def test_a_spoofed_address_header_does_not_reset_the_limit():
    guest = Adult()
    codes = [guest.http.post("/api/auth/enter", json={"email": f"p{i}@x.com", "name": "p"},
                             headers={"x-forwarded-for": f"10.0.0.{i}", "x-real-ip": f"10.0.1.{i}"}).status_code
             for i in range(31)]
    assert codes[-1] == 429


def test_invite_only_the_intended_email_and_resend_replaces_link():
    ana, ben, eve = Adult("ana@x.com", "Ana"), Adult("ben@x.com", "Ben"), Adult("eve@x.com", "Eve")
    old = ana.post("/invites", {"email": "ben@x.com"})["path"].rsplit("/", 1)[1]
    new = ana.post("/invites", {"email": "ben@x.com"})["path"].rsplit("/", 1)[1]
    assert ben.get(f"/invites/{old}")["state"] == "revoked"
    eve.post(f"/invites/{new}/accept", status=403)
    ben.post(f"/invites/{new}/accept")
    assert ana.get("/me")["partner"]["name"] == "Ben"
    ben.post(f"/invites/{new}/accept", status=409)
    ana.post("/invites", {"email": "eve@x.com"}, status=409)


def test_profiles_are_shared_with_partner_and_conflicts_are_rejected():
    ana, ben, eve = Adult("ana@x.com"), Adult("ben@x.com"), Adult("eve@x.com")
    link(ana, ben)
    child = ana.child()
    assert [p["name"] for p in ben.get("/me")["profiles"]] == ["Maya"]
    assert eve.get("/me")["profiles"] == []
    eve.patch(f"/profiles/{child['id']}", {"revision": 1, "name": "x"}, status=404)
    ben.patch(f"/profiles/{child['id']}", {"revision": 1, "name": "Maya R"})
    ana.patch(f"/profiles/{child['id']}", {"revision": 1, "name": "Stale"}, status=409)
    ben.delete(f"/profiles/{child['id']}", status=404)
    ben.post("/family/unlink")
    assert ben.get("/me")["profiles"] == [] and ben.get("/me")["partner"] is None


def test_pregnancy_pause_and_confirmed_transition():
    ana = Adult("ana@x.com")
    preg = ana.post("/profiles", {"kind": "pregnancy", "name": "Baby", "due_date": str(TODAY + timedelta(days=100))})
    assert ana.get("/me")["profiles"][0]["stage_info"]["point"] == 25
    ana.patch(f"/profiles/{preg['id']}", {"revision": 1, "status": "paused"})
    assert ana.get("/me")["profiles"][0]["stage_info"]["eligible"] is False
    ana.post(f"/profiles/{preg['id']}/transition", {"revision": 2, "name": "Noa", "birth_date": str(TODAY)})
    kinds = {(p["kind"], p["status"]) for p in ana.get("/me")["profiles"]}
    assert kinds == {("pregnancy", "transitioned"), ("child", "active")}
    ana.post("/profiles", {"kind": "child", "name": "Z", "birth_date": str(TODAY + timedelta(days=1))}, status=422)


def test_account_deletion_needs_the_email_typed():
    ana = Adult("ana@x.com")
    ana.child()
    assert ana.get("/me/deletion-preview")["profiles"] == 1
    ana.post("/me/delete", {"confirm_email": "no@x.com"}, status=422)
    ana.post("/me/delete", {"confirm_email": "ana@x.com"})
    assert ana.get("/me") == {"user": None}
