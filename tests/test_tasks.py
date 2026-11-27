"""Tasks: the inbox and the four boxes of the Eisenhower matrix."""

GENERAL_STUDY = 1
INBOX = 0


def tasks(api):
    return api.get("/api/tasks")


def task(api, task_id):
    return next(t for t in tasks(api) if t["id"] == task_id)


def titles_in(api, quadrant):
    return [t["title"] for t in tasks(api) if t["quadrant"] == quadrant]


def test_new_tasks_go_to_the_end_of_the_inbox(api):
    api.post("/api/tasks", {"title": "  First "})
    api.post("/api/tasks", {"title": "Second"})
    assert titles_in(api, INBOX) == ["First", "Second"]


def test_bad_tasks(api):
    api.post("/api/tasks", {"title": ""}, status=400)
    api.post("/api/tasks", {"title": "x" * 201}, status=400)
    api.post("/api/tasks", {"title": "Ok", "quadrant": 5}, status=400)
    api.post("/api/tasks", {"title": "Ok", "item_id": 999}, status=404)
    api.post("/api/tasks", {"title": "Ok", "due_day": "2026-1-5"}, status=400)
    api.post("/api/tasks", {"title": "Ok", "due_day": "2026-02-30"}, status=400)
    api.post("/api/tasks", {"title": "Ok", "estimate": 0}, status=400)


def test_ticking_off(api):
    new = api.post("/api/tasks", {"title": "Essay"})["id"]
    api.patch(f"/api/tasks/{new}", {"done": True})
    assert task(api, new)["done"] == 1
    assert task(api, new)["done_at"] > 0
    api.patch(f"/api/tasks/{new}", {"done": False})
    assert task(api, new)["done_at"] is None
    api.patch(f"/api/tasks/{new}", {"done": "yes"}, status=400)


def test_moving_between_boxes(api):
    a = api.post("/api/tasks", {"title": "A", "quadrant": 1})["id"]
    api.post("/api/tasks", {"title": "B", "quadrant": 1})
    c = api.post("/api/tasks", {"title": "C"})["id"]
    # C goes into box 1, just before A.
    api.patch(f"/api/tasks/{c}", {"quadrant": 1, "before_id": a})
    assert titles_in(api, 1) == ["C", "A", "B"]
    assert titles_in(api, INBOX) == []
    # Without before_id, to the end.
    api.patch(f"/api/tasks/{a}", {"quadrant": 1})
    assert titles_in(api, 1) == ["C", "B", "A"]


def test_due_date_and_estimate(api):
    new = api.post("/api/tasks", {"title": "Essay", "due_day": "2026-12-01", "estimate": 4})["id"]
    assert (task(api, new)["due_day"], task(api, new)["estimate"]) == ("2026-12-01", 4)
    # Renaming leaves them alone; None clears them.
    api.patch(f"/api/tasks/{new}", {"title": "Long essay"})
    assert task(api, new)["estimate"] == 4
    api.patch(f"/api/tasks/{new}", {"due_day": None, "estimate": None})
    assert (task(api, new)["due_day"], task(api, new)["estimate"]) == (None, None)


def test_focus_mode(api):
    new = api.post("/api/tasks", {"title": "Essay"})["id"]
    api.patch(f"/api/tasks/{new}", {"focus_mode": "stopwatch"})
    assert task(api, new)["focus_mode"] == "stopwatch"
    api.patch(f"/api/tasks/{new}", {"focus_mode": "nap"}, status=400)


def test_task_counts_its_work(api):
    new = api.post("/api/tasks", {"title": "Essay", "item_id": GENERAL_STUDY})["id"]
    for n, focus in enumerate([1500, 1500, 600]):
        api.post("/api/sessions", {
            "client_id": str(n), "item_id": GENERAL_STUDY, "task_id": new,
            "started_at": 0, "ended_at": focus * 1000, "planned_seconds": 1500, "focus_seconds": focus,
        })
    assert task(api, new)["pomodoros"] == 2
    assert task(api, new)["focus_seconds"] == 3600


def test_deleting_a_task(api, day):
    new = api.post("/api/tasks", {"title": "Essay", "item_id": GENERAL_STUDY})["id"]
    api.post("/api/sessions", {
        "client_id": "a", "item_id": GENERAL_STUDY, "task_id": new,
        "started_at": 0, "ended_at": 1_500_000, "planned_seconds": 1500, "focus_seconds": 1500,
    })
    api.post("/api/plans", {"day": day(1), "scope": "task", "task_id": new, "measure": "tick"})

    api.delete(f"/api/tasks/{new}")

    assert tasks(api) == []
    # Its work stays; its plans mean nothing without it.
    assert api.get("/api/sessions")[0]["task_id"] is None
    assert api.get(f"/api/plans?from={day(0)}&to={day(7)}") == []
