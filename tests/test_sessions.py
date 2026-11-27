"""Recorded work: Pomodoros and stopwatch runs."""
from backend.api.sessions import clean_pauses, refit_end

GENERAL_STUDY = 1
MINUTE = 60_000          # in milliseconds, like the timestamps


def pomodoro(client_id="a", start=0, minutes=25, focus_minutes=None, **extra):
    """What the page sends when a Pomodoro ends."""
    focus = (focus_minutes or minutes) * 60
    return {
        "client_id": client_id, "item_id": GENERAL_STUDY,
        "started_at": start, "ended_at": start + focus * 1000,
        "planned_seconds": minutes * 60, "focus_seconds": focus, **extra,
    }


def test_finished_pomodoro(api):
    api.post("/api/sessions", pomodoro())
    [session] = api.get("/api/sessions")
    assert session["completed"] == 1
    assert session["mode"] == "pomodoro"
    assert session["pauses"] == []


def test_unfinished_pomodoro(api):
    api.post("/api/sessions", pomodoro(focus_minutes=10))
    assert api.get("/api/sessions")[0]["completed"] == 0


def test_sending_twice_saves_once(api):
    # The page retries when the network fails; the same Pomodoro must not count twice.
    api.post("/api/sessions", pomodoro("same"))
    api.post("/api/sessions", pomodoro("same"))
    assert len(api.get("/api/sessions")) == 1


def test_stopwatch_never_counts_as_a_pomodoro(api):
    api.post("/api/sessions", pomodoro(mode="stopwatch", minutes=25, focus_minutes=90))
    [session] = api.get("/api/sessions")
    assert session["completed"] == 0
    assert session["planned_seconds"] == session["focus_seconds"] == 90 * 60


def test_bad_sessions(api):
    api.post("/api/sessions", pomodoro(client_id=""), status=400)
    api.post("/api/sessions", pomodoro(item_id=999), status=404)
    api.post("/api/sessions", pomodoro(mode="nap"), status=400)
    api.post("/api/sessions", pomodoro(note="x" * 501), status=400)
    api.post("/api/sessions", {**pomodoro(), "ended_at": -1}, status=400)
    api.post("/api/sessions", {**pomodoro(), "focus_seconds": 0}, status=400)


def test_session_for_a_deleted_task_is_kept(api):
    # The task was deleted while its timer was still running.
    api.post("/api/sessions", pomodoro(task_id=12345))
    [session] = api.get("/api/sessions")
    assert session["task_id"] is None


def test_reading_a_time_range(api):
    for n in range(3):
        api.post("/api/sessions", pomodoro(f"s{n}", start=n * 60 * MINUTE))
    found = api.get(f"/api/sessions?since={60 * MINUTE}&until={120 * MINUTE}")
    assert [s["client_id"] for s in found] == ["s1"]
    # Newest first.
    assert [s["client_id"] for s in api.get("/api/sessions")] == ["s2", "s1", "s0"]
    api.get("/api/sessions?since=yesterday", status=400)


def test_editing_the_length(api):
    api.post("/api/sessions", pomodoro())
    [session] = api.get("/api/sessions")
    api.patch(f"/api/sessions/{session['id']}", {"focus_seconds": 20 * 60, "note": " tired "})
    [session] = api.get("/api/sessions")
    assert session["ended_at"] == 20 * MINUTE    # the end moves with it
    assert session["completed"] == 0             # now shorter than planned
    assert session["note"] == "tired"


def test_editing_a_stopwatch_run(api):
    api.post("/api/sessions", pomodoro(mode="stopwatch"))
    [session] = api.get("/api/sessions")
    api.patch(f"/api/sessions/{session['id']}", {"focus_seconds": 40 * 60})
    [session] = api.get("/api/sessions")
    assert session["planned_seconds"] == 40 * 60
    assert session["completed"] == 0


def test_moving_to_another_item_and_deleting(api):
    api.post("/api/sessions", pomodoro())
    [session] = api.get("/api/sessions")
    api.patch(f"/api/sessions/{session['id']}", {"item_id": 2})
    assert api.get("/api/sessions")[0]["item_id"] == 2
    api.patch(f"/api/sessions/{session['id']}", {"item_id": 999}, status=404)
    api.delete(f"/api/sessions/{session['id']}")
    assert api.get("/api/sessions") == []
    api.delete(f"/api/sessions/{session['id']}", status=404)


# ---- pauses -------------------------------------------------------------------
# These test the functions directly, without the server: they're plain Python.

def test_pauses_are_cleaned_rather_than_refused():
    started, ended = 1000, 9000
    sent = [
        [500, 2000],         # starts before the session: cut to [1000, 2000]
        [3000, 4000],
        [3500, 5000],        # overlaps the one before: dropped
        "junk", [1, 2, 3], [True, 5],
        [6000, 6000],        # zero length: dropped
        [8000, 12000],       # runs past the end: cut to [8000, 9000]
    ]
    assert clean_pauses(sent, started, ended) == [[1000, 2000], [3000, 4000], [8000, 9000]]
    assert clean_pauses("not a list", started, ended) == []


def test_refit_end_skips_over_pauses():
    # 10 s of work, a 10 s pause, then work again.
    pauses = [[10_000, 20_000]]
    # 15 s of focus: 10 before the pause, 5 after it.
    assert refit_end(0, 15, pauses) == (25_000, [[10_000, 20_000]])
    # 5 s of focus ends before the pause, which no longer belongs to the session.
    assert refit_end(0, 5, pauses) == (5_000, [])


def test_editing_a_session_with_pauses(api):
    api.post("/api/sessions", {
        **pomodoro(), "ended_at": 35 * MINUTE,
        "pauses": [[10 * MINUTE, 20 * MINUTE]],
    })
    [session] = api.get("/api/sessions")
    api.patch(f"/api/sessions/{session['id']}", {"focus_seconds": 5 * 60})
    [session] = api.get("/api/sessions")
    assert session["ended_at"] == 5 * MINUTE
    assert session["pauses"] == []
