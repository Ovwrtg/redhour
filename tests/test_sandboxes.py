"""The demo: a private sandbox of demo data for each visitor."""
import json
import os
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from backend.db import connect
from backend.api.settings import study_today
from backend.sandboxes import COOKIE, LIFETIME, clean_time_zone, visitor_key

PNG = b"\x89PNG\r\n\x1a\n" + b"rest of the picture"


def sandbox_of(visitor):
    """The sandbox id in this visitor's cookie, or None."""
    return next((cookie.value for cookie in visitor.cookies if cookie.name == COOKIE), None)


def age(site, sandbox_id, seconds):
    """Pretends a sandbox was made this many seconds earlier than it was."""
    meta_path = site.sandboxes.root / sandbox_id / "sandbox.json"
    meta = json.loads(meta_path.read_text())
    meta["created"] -= seconds
    meta_path.write_text(json.dumps(meta))


# ---- making and using a sandbox ------------------------------------------------

def test_first_visit_gets_a_sandbox_full_of_demo_data(demo):
    site = demo()
    visitor = site.visitor()
    response = visitor.send("GET", "/api/bootstrap")
    assert response.status == 200
    cookie = response.headers["Set-Cookie"]
    assert cookie.startswith(f"{COOKIE}=")
    for part in (f"Max-Age={LIFETIME}", "Path=/", "HttpOnly", "SameSite=Lax"):
        assert part in cookie
    assert "Secure" not in cookie                  # plain HTTP here, as on Minerva
    assert site.ids() == [sandbox_of(visitor)]
    assert len(visitor.get("/api/sessions")) > 300

    # Later requests use the same sandbox, and don't set the cookie again.
    again = visitor.send("GET", "/api/bootstrap")
    assert "Set-Cookie" not in again.headers
    assert site.ids() == [sandbox_of(visitor)]


def test_secure_cookie_over_https(demo):
    visitor = demo().visitor()
    response = visitor.send("GET", "/api/bootstrap", headers={"X-Forwarded-Proto": "https"})
    assert "Secure" in response.headers["Set-Cookie"]


def test_visitors_dont_see_each_other(demo):
    site = demo()
    alice, bob = site.visitor(), site.visitor()
    alice.bootstrap()
    bob.bootstrap()
    alice.post("/api/groups", {"name": "Alice's group"})
    bob.put("/api/settings", {"timeFormat": "12h"})

    assert "Alice's group" not in [g["name"] for g in bob.bootstrap()["groups"]]
    assert alice.bootstrap()["settings"]["timeFormat"] == "24h"
    assert len(site.ids()) == 2


def test_loading_the_page_makes_no_sandbox(demo):
    # Crawlers that don't run the page's JavaScript only ever do this.
    site = demo()
    visitor = site.visitor()
    for path in ("/", "/static/app.js", "/robots.txt"):
        response = visitor.send("GET", path)
        assert response.status == 200
        assert "Set-Cookie" not in response.headers
    assert site.ids() == []


def test_no_sandbox_no_api(demo):
    # Only the page's first request makes a sandbox. Anything else without one is
    # refused: an expired demo, or a browser that blocks cookies.
    site = demo()
    visitor = site.visitor()
    visitor.get("/api/sessions", status=401)
    visitor.post("/api/groups", {"name": "x"}, status=401)
    assert site.ids() == []


def test_made_up_cookies_are_ignored(demo):
    site = demo()
    visitor = site.visitor()
    for fake in ("../../../etc", "0" * 32, "not a cookie at all;;=="):
        response = visitor.send("GET", "/api/sessions", headers={"Cookie": f"{COOKIE}={fake}"})
        assert response.status == 401
    assert site.ids() == []


def test_uploads_are_off(demo):
    visitor = demo().visitor()
    visitor.bootstrap()
    response = visitor.send("POST", "/api/backgrounds", PNG, content_type="image/png")
    assert response.status == 403
    # The built-in photos still work, with or without a sandbox.
    photo = visitor.bootstrap()["backgrounds"][0]
    assert demo().visitor().send("GET", f"/backgrounds/{photo}").status == 200


# ---- 4 days, then gone -----------------------------------------------------------

def test_expired_sandbox_is_replaced(demo):
    site = demo()
    visitor = site.visitor()
    visitor.bootstrap()
    old = sandbox_of(visitor)
    age(site, old, LIFETIME + 60)

    # Still the same link: they just get a fresh sandbox.
    visitor.get("/api/sessions", status=401)
    response = visitor.send("GET", "/api/bootstrap")
    assert "Set-Cookie" in response.headers
    assert sandbox_of(visitor) != old

    site.sandboxes.cleanup()
    assert site.ids() == [sandbox_of(visitor)]


def test_cleanup_keeps_live_sandboxes_and_removes_broken_ones(demo):
    site = demo()
    visitor = site.visitor()
    visitor.bootstrap()
    half_made = site.sandboxes.root / ("f" * 32)
    half_made.mkdir()                               # no sandbox.json
    site.sandboxes.cleanup()
    assert site.ids() == [sandbox_of(visitor)]


# ---- limits ---------------------------------------------------------------------

def test_when_full_the_least_recently_used_goes(demo):
    site = demo(max_sandboxes=2)
    first, second, third = site.visitor("10.0.0.1"), site.visitor("10.0.0.2"), site.visitor("10.0.0.3")
    first.bootstrap()
    second.bootstrap()
    # The second one hasn't been used for an hour; the first one was used just now.
    meta = site.sandboxes.root / sandbox_of(second) / "sandbox.json"
    os.utime(meta, (time.time() - 3600, time.time() - 3600))

    third.bootstrap()

    assert sorted(site.ids()) == sorted([sandbox_of(first), sandbox_of(third)])
    first.get("/api/sessions")
    second.get("/api/sessions", status=401)


def test_new_sandboxes_per_hour(demo):
    site = demo(new_per_hour=2)
    site.visitor("203.0.113.7").bootstrap()
    site.visitor("203.0.113.7").bootstrap()
    response = site.visitor("203.0.113.7").send("GET", "/api/bootstrap")
    assert response.status == 429
    # Someone else isn't affected.
    site.visitor("198.51.100.1").bootstrap()
    assert len(site.ids()) == 3


def test_ipv6_homes_count_as_one():
    home = visitor_key("2001:db8:1:2::5")
    assert visitor_key("2001:db8:1:2:ffff:ffff:ffff:1") == home        # same home, another address
    assert visitor_key("2001:db8:1:3::5") != home                        # the neighbours
    assert visitor_key("203.0.113.7") == "203.0.113.7"                   # IPv4: the address itself


def test_size_limit(demo):
    site = demo(max_bytes=1000)                    # smaller than the demo data itself
    visitor = site.visitor()
    visitor.bootstrap()
    response = visitor.send("POST", "/api/groups", {"name": "One more"})
    assert response.status == 507
    # Reading still works.
    visitor.get("/api/sessions")


# ---- the visitor's time zone -----------------------------------------------------

def test_time_zone(demo):
    site = demo()
    # Kiritimati is UTC+14 and Pago Pago UTC-11: always on different dates.
    for zone in ("Pacific/Kiritimati", "Pacific/Pago_Pago"):
        visitor = site.visitor(time_zone=zone)
        visitor.bootstrap()
        folder = site.sandboxes.open(sandbox_of(visitor))
        db = connect(folder)
        try:
            today = study_today(db)
        finally:
            db.close()
        assert today == (datetime.now(ZoneInfo(zone)) - timedelta(hours=2)).date().isoformat()


def test_unusable_time_zones_become_utc():
    assert clean_time_zone("Europe/Madrid") == "Europe/Madrid"
    for bad in (None, "", "Mars/Olympus_Mons", "../../etc/passwd", "/etc/localtime", "x" * 100, 5):
        assert clean_time_zone(bad) == "UTC"


def test_personal_instance_has_no_cookies(api):
    response = api.send("GET", "/api/bootstrap")
    assert "Set-Cookie" not in response.headers


# ---- what the page needs for the banner, and Start over ---------------------------

def test_bootstrap_says_when_the_sandbox_ends(demo):
    visitor = demo().visitor()
    before = time.time() * 1000
    expires = visitor.bootstrap()["demo"]["expiresAt"]
    assert before + LIFETIME * 1000 - 5000 <= expires <= time.time() * 1000 + LIFETIME * 1000


def test_start_over(demo):
    site = demo()
    visitor = site.visitor()
    visitor.bootstrap()
    visitor.post("/api/groups", {"name": "Something I added"})
    old = sandbox_of(visitor)

    visitor.post("/api/demo/start-over", {})

    assert sandbox_of(visitor) != old
    assert site.ids() == [sandbox_of(visitor)]                       # the old one is gone
    assert "Something I added" not in [g["name"] for g in visitor.bootstrap()["groups"]]


def test_start_over_needs_json_and_counts_towards_the_limit(demo):
    site = demo(new_per_hour=2)
    visitor = site.visitor()
    visitor.bootstrap()
    # Like every change, only JSON: another website can't press the button for you.
    assert visitor.send("POST", "/api/demo/start-over", b"", content_type="text/plain").status == 415
    visitor.post("/api/demo/start-over", {})
    visitor.post("/api/demo/start-over", {}, status=429)
    # Refused, so the sandbox it had is kept.
    visitor.get("/api/sessions")


def test_no_start_over_in_the_personal_instance(api):
    api.post("/api/demo/start-over", {}, status=404)
