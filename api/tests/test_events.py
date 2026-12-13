"""F08 and F09: publish rules, guest replies and edits, consent, opt-out, cancellation (AT-06)."""
from datetime import timedelta

from conftest import TODAY, Adult

WHEN = TODAY + timedelta(days=30)


def draft(host, template="birthday-confetti", **extra):
    return host.post("/events", {
        "template_id": template, "title": "Maya turns two", "host_name": "Ana", "starts_at": f"{WHEN}T15:00:00",
        "timezone": "America/Chicago", "location": "12 Oak Lane", "deadline": str(WHEN - timedelta(days=5)),
        "max_party": 3, **extra,
    })["id"]


def test_free_event_publishes_and_guest_edit_replaces_the_count():
    host = Adult("ana@x.com")
    event = draft(host)
    guest_link = host.post(f"/events/{event}/guests", {"name": "Lee", "email": "lee@x.com"})["token"]
    visitor = Adult()
    visitor.get(f"/rsvp/{guest_link}", status=404)  # still a draft
    host.post(f"/events/{event}/publish")

    page = visitor.get(f"/rsvp/{guest_link}")
    assert page["party"]["name"] == "Lee" and "guests" not in page and "host_id" not in page
    visitor.put(f"/rsvp/{guest_link}", {"response": "attending", "adults": 3, "children": 1}, status=422)
    visitor.put(f"/rsvp/{guest_link}", {"response": "attending", "adults": 2, "children": 1})
    visitor.put(f"/rsvp/{guest_link}", {"response": "attending", "adults": 1, "children": 1})
    counts = host.get(f"/events/{event}")["counts"]
    assert (counts["adults"], counts["children"], counts["invited"]) == (1, 1, 1)
    Adult("eve@x.com").get(f"/events/{event}", status=404)


def test_shared_link_needs_open_rsvp_and_retries_do_not_duplicate():
    host = Adult("ana@x.com")
    closed, opened = draft(host), draft(host, open_rsvp=True)
    shared_closed = host.post(f"/events/{closed}/publish")["share_token"]
    shared = host.post(f"/events/{opened}/publish")["share_token"]
    visitor = Adult()
    reply = {"response": "attending", "adults": 2, "name": "Kit", "client_key": "browser-key-1"}
    visitor.put(f"/rsvp/{shared_closed}", reply, status=403)
    first = visitor.put(f"/rsvp/{shared}", reply)
    assert visitor.put(f"/rsvp/{shared}", reply)["edit_token"] == first["edit_token"]
    assert host.get(f"/events/{opened}")["counts"]["invited"] == 1
    assert visitor.get(f"/rsvp/{shared}")["party"] is None
    new = host.post(f"/events/{opened}/revoke-link")["share_token"]
    visitor.get(f"/rsvp/{shared}", status=404)
    visitor.get(f"/rsvp/{new}")


def test_sms_needs_consent_opt_out_wins_and_cancel_closes_replies():
    host = Adult("ana@x.com")
    event = draft(host)
    token = host.post(f"/events/{event}/guests",
                      {"name": "Lee", "email": "lee@x.com", "phone": "+1 512 555 0100"})["token"]
    host.post(f"/events/{event}/publish")
    send = {"purpose": "invite", "channels": ["email", "sms"]}
    assert host.post(f"/events/{event}/send", send) == {"sent": 1, "suppressed": 0, "duplicate": 0,
                                                        "no_permission": 1}
    visitor = Adult()
    visitor.put(f"/rsvp/{token}/preferences", {"email_ok": False, "sms_ok": True})
    result = host.post(f"/events/{event}/send", send)
    assert (result["sent"], result["no_permission"]) == (1, 1)  # the text goes, email is withheld
    assert host.post(f"/events/{event}/send", send)["duplicate"] == 1

    host.post(f"/events/{event}/cancel")
    visitor.put(f"/rsvp/{token}", {"response": "declined"}, status=409)
    assert visitor.get(f"/rsvp/{token}")["status"] == "cancelled"
    host.post(f"/events/{event}/cancel")
    cancels = [m for m in host.get(f"/events/{event}")["messages"] if m["purpose"] == "cancel"]
    assert [m["channel"] for m in cancels] == ["sms"]


def test_another_guest_link_cannot_undo_an_opt_out():
    host = Adult("ana@x.com")
    event = draft(host)
    lee = host.post(f"/events/{event}/guests", {"name": "Lee", "email": "lee@x.com"})["token"]
    host.post(f"/events/{event}/publish")
    Adult().put(f"/rsvp/{lee}/preferences", {"email_ok": False, "sms_ok": False})
    other = draft(Adult("eve@x.com"))
    eve = Adult()
    eve.post("/auth/enter", {"email": "eve@x.com"})
    link = eve.post(f"/events/{other}/guests", {"name": "Lee again", "email": "lee@x.com"})["token"]
    eve.post(f"/events/{other}/publish")
    Adult().put(f"/rsvp/{link}/preferences", {"email_ok": True, "sms_ok": False})
    result = eve.post(f"/events/{other}/send", {"purpose": "invite", "channels": ["email"]})
    assert (result["suppressed"], result["sent"]) == (1, 0)


def test_opting_out_first_does_not_let_a_link_lift_a_later_opt_out():
    """One row per link: the address stays blocked while anyone's opt-out remains."""
    eve = Adult("eve@x.com")
    theirs = draft(eve)
    eve_link = eve.post(f"/events/{theirs}/guests", {"name": "Lee", "email": "lee@x.com"})["token"]
    eve.post(f"/events/{theirs}/publish")
    Adult().put(f"/rsvp/{eve_link}/preferences", {"email_ok": False, "sms_ok": False})

    host = Adult("ana@x.com")
    event = draft(host)
    lee = host.post(f"/events/{event}/guests", {"name": "Lee", "email": "lee@x.com"})["token"]
    host.post(f"/events/{event}/publish")
    Adult().put(f"/rsvp/{lee}/preferences", {"email_ok": False, "sms_ok": False})

    Adult().put(f"/rsvp/{eve_link}/preferences", {"email_ok": True, "sms_ok": False})
    result = eve.post(f"/events/{theirs}/send", {"purpose": "invite", "channels": ["email"]})
    assert (result["suppressed"], result["sent"]) == (1, 0)


def test_premium_needs_payment_and_tips_start_at_zero():
    host = Adult("ana@x.com")
    event = draft(host, "shower-linen")
    host.post(f"/events/{event}/publish", status=409)
    assert host.get(f"/events/{event}")["fee_due_cents"] == 900
    host.post(f"/events/{event}/pay", {"outcome": "decline", "reference": "ref-00001"})
    host.post(f"/events/{event}/publish", status=409)
    host.post(f"/events/{event}/pay", {"outcome": "succeed", "reference": "ref-00002"})
    assert host.get(f"/events/{event}")["event"]["tip_cents"] == 0
    host.post(f"/events/{event}/publish")
    free = draft(host)
    host.post(f"/events/{free}/pay", {"outcome": "succeed", "reference": "ref-00003"}, status=422)


def test_deadline_is_enforced():
    host = Adult("ana@x.com")
    event = draft(host, deadline=str(TODAY - timedelta(days=2)))
    token = host.post(f"/events/{event}/guests", {"name": "Lee"})["token"]
    host.post(f"/events/{event}/publish")
    Adult().put(f"/rsvp/{token}", {"response": "attending", "adults": 1}, status=409)
    assert Adult().get("/cron/reminders") == {"ok": True}
