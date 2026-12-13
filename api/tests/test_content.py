"""F04: browse and search as a guest; draft, review, publish, edit, withdraw (AT-03, AT-07)."""
from conftest import Adult

ARTICLE = {"slug": "test-guide", "stage": "child", "from_point": 12, "to_point": 23, "topic": "sleep",
           "title": "Quiet evenings", "summary": "A calm routine.", "body": "Dim the lights and read a book.",
           "author": "Editor"}


def owner():
    boss = Adult("boss@x.com", "Boss")
    boss.post("/staff/unlock", {"code": "test-staff-code"})
    return boss


def test_guest_browses_and_searches():
    guest = Adult()
    week = guest.get("/guides?stage=pregnancy&point=20")["items"]
    assert week and all(i["from_point"] <= 20 <= i["to_point"] for i in week)
    assert [i["slug"] for i in guest.get("/guides?q=car+seat&perspective=mom")["items"]].count("car-seat-prep") == 1
    assert guest.get("/guides?q=zzzqqq")["items"] == []
    assert guest.get("/guides/toddler-12-23")["reviewer"].startswith("Sample")


def test_staff_console_needs_the_code_and_a_role():
    boss = Adult("boss@x.com")
    boss.get("/staff/content", status=403)
    boss.post("/staff/unlock", {"code": "nope"}, status=403)
    boss.post("/staff/unlock", {"code": "test-staff-code"})
    boss.get("/staff/content")
    stranger = Adult("stranger@x.com")
    stranger.post("/staff/unlock", {"code": "test-staff-code"}, status=403)


def test_publish_needs_reviewer_approval_and_edits_keep_the_live_version():
    boss = owner()
    item = boss.post("/staff/content", ARTICLE)["id"]
    path = f"/staff/content/{item}"
    boss.post(f"{path}/publish", {"revision": 1}, status=409)
    boss.post(f"{path}/submit", {"revision": 1})
    boss.post(f"{path}/review", {"revision": 1, "approve": True}, status=403)  # owner is not a reviewer
    boss.post("/staff/roles", {"email": "boss@x.com", "role": "reviewer"}, status=404)  # arrives with F10
    reviewer = Adult("rev@x.com", "Dr Rev")
    grant(reviewer, "reviewer")
    reviewer.post(f"{path}/review", {"revision": 1, "approve": True})
    reviewer.post(f"{path}/publish", {"revision": 1}, status=403)
    boss.post(f"{path}/publish", {"revision": 1})
    guest = Adult()
    assert guest.get("/guides/test-guide")["title"] == "Quiet evenings"

    boss.put(path, {**ARTICLE, "title": "Changed", "revision": 1})
    assert guest.get("/guides/test-guide")["title"] == "Quiet evenings"
    boss.post(f"{path}/publish", {"revision": 2}, status=409)

    boss.post(f"{path}/withdraw", {"revision": 2, "replacement_slug": "toddler-12-23"})
    assert guest.get("/guides/test-guide") == {"withdrawn": True, "replacement_slug": "toddler-12-23"}
    assert all(i["slug"] != "test-guide" for i in guest.get("/guides?stage=child&point=14")["items"])


def test_nobody_reviews_their_own_revision():
    boss = owner()
    grant(boss, "reviewer")
    item = boss.post("/staff/content", ARTICLE)["id"]
    boss.post(f"/staff/content/{item}/submit", {"revision": 1})
    boss.post(f"/staff/content/{item}/review", {"revision": 1, "approve": True}, status=403)
    # A later revision by someone else still carries the first author's words.
    writer = Adult("writer@x.com", "Writer")
    grant(writer, "editor")
    writer.put(f"/staff/content/{item}", {**ARTICLE, "title": "Edited by another", "revision": 1})
    writer.post(f"/staff/content/{item}/submit", {"revision": 2})
    boss.post(f"/staff/content/{item}/review", {"revision": 2, "approve": True}, status=403)


def grant(person: Adult, role: str):
    import psycopg
    from conftest import ADMIN

    with psycopg.connect(ADMIN) as conn:
        conn.execute("insert into parenting.staff_roles select id, %s from parenting.users where email = %s",
                     (role, person.email))
    person.post("/staff/unlock", {"code": "test-staff-code"})
