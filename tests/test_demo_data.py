"""The demo's made-up data (backend/demo_data.py), as a visitor finds it."""
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from backend.demo_data import GROUPS, TODAY, next_workday


def today_in(zone):
    """Today where the visitor is, with the day starting at 2 AM like the app's."""
    return (datetime.now(ZoneInfo(zone)) - timedelta(hours=2)).date()


def test_the_demo_has_something_everywhere(demo):
    visitor = demo().visitor(time_zone="Europe/Madrid")
    data = visitor.bootstrap()
    today = today_in("Europe/Madrid")

    # The demo's own groups, instead of the ones a new copy starts with.
    assert [g["name"] for g in data["groups"]] == ["Work", "Learning", "Personal"]
    assert len(data["goals"]) == 2
    # Tasks in the inbox and all four boxes, and some already done.
    assert {t["quadrant"] for t in data["tasks"] if not t["done"]} == {0, 1, 2, 3, 4}
    assert any(t["done"] and t["pomodoros"] for t in data["tasks"])
    # Plans today and on the next working day (Monday, if today is Friday), some at a set time.
    next_day = next_workday(today)
    plans = visitor.get(f"/api/plans?from={today}&to={next_day + timedelta(days=1)}")
    assert {p["day"] for p in plans} == {today.isoformat(), next_day.isoformat()}
    assert any(p["start_min"] is not None for p in plans)
    # Pomodoros and stopwatch runs, all of them already over.
    sessions = visitor.get("/api/sessions")
    assert {s["mode"] for s in sessions} == {"pomodoro", "stopwatch"}
    assert max(s["ended_at"] for s in sessions) <= time.time() * 1000
    # Something to see straight away.
    assert data["settings"]["dayPanelOpen"] is True


def test_the_demo_is_dated_from_the_visit(demo):
    site = demo()
    # On opposite sides of the date line, so their todays are always different dates.
    for zone in ("Pacific/Kiritimati", "Pacific/Pago_Pago"):
        visitor = site.visitor(time_zone=zone)
        today = today_in(zone)
        tasks = {t["title"]: t for t in visitor.bootstrap()["tasks"]}
        review = tasks["Review the pull request for the search page"]
        assert review["due_day"] == today.isoformat()
        plans = visitor.get(f"/api/plans?from={today}&to={today + timedelta(days=1)}")
        assert review["id"] in [p["task_id"] for p in plans]


def test_every_visitor_gets_the_same_story(demo):
    # The random numbers always start from the same seed.
    site = demo()
    first, second = site.visitor(time_zone="Europe/Madrid"), site.visitor(time_zone="Europe/Madrid")
    first.bootstrap()
    second.bootstrap()

    def story(visitor):
        return [(s["item_id"], s["focus_seconds"], s["mode"], s["note"]) for s in visitor.get("/api/sessions")]

    assert story(first) == story(second)


def test_next_workday():
    friday = datetime(2026, 11, 27).date()
    assert next_workday(friday).weekday() == 0                   # Monday
    assert next_workday(friday - timedelta(days=1)) == friday    # Thursday to Friday


def test_no_two_sessions_overlap(demo):
    # Only one timer runs at a time in the real app, so the story mustn't have two either.
    visitor = demo().visitor()
    visitor.bootstrap()
    sessions = sorted(visitor.get("/api/sessions"), key=lambda s: s["started_at"])
    for earlier, later in zip(sessions, sessions[1:]):
        assert later["started_at"] >= earlier["ended_at"]


def test_todays_story_is_in_order_and_never_overlaps():
    # One timer runs at a time in the real app, so the demo's day must look like that too.
    items = {name for _, _, names in GROUPS for name in names}
    ends = 0
    for hour, minute, minutes, item, _note, mode in TODAY:
        start = hour * 60 + minute
        assert start >= ends + 5                     # at least a 5-minute break
        assert item in items and mode in ("pomodoro", "stopwatch")
        ends = start + minutes


def test_todays_story_can_end_early_for_screenshots(demo, monkeypatch):
    # REDHOUR_DEMO_DAY_UNTIL stops today's story at that time, whatever the real time.
    # Today's first Pomodoro starts at 07:30, so at 07:00 there's nothing yet today.
    monkeypatch.setenv("REDHOUR_DEMO_DAY_UNTIL", "07:00")
    visitor = demo().visitor(time_zone="Europe/Madrid")
    visitor.bootstrap()
    today = today_in("Europe/Madrid")
    day_starts = datetime.combine(today, datetime.min.time(), ZoneInfo("Europe/Madrid")).timestamp() * 1000
    assert not [s for s in visitor.get("/api/sessions") if s["started_at"] >= day_starts]
