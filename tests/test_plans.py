"""The planner, and goals filling it in. DESIGN.md explains the rules tested here."""
from datetime import date

STUDIES, PERSONAL = 1, 2
GENERAL_STUDY, CLEANING = 1, 2
EVERY_DAY = 127          # one bit per weekday, Monday first
MONDAY = 1


def plans(api, start, end):
    return api.get(f"/api/plans?from={start}&to={end}")


def amounts(api, on_day):
    """What's planned on one day, as {(scope, id, from a goal?): amount}."""
    next_day = date.fromisoformat(on_day).toordinal() + 1
    return {
        (e["scope"], e["group_id"] or e["item_id"] or e["task_id"], e["goal_id"] is not None): e["amount"]
        for e in plans(api, on_day, date.fromordinal(next_day).isoformat())
    }


def item_plan(on_day, amount, item=GENERAL_STUDY, **extra):
    return {"day": on_day, "scope": "item", "item_id": item, "measure": "pomodoros", "amount": amount, **extra}


# ---- plain plans --------------------------------------------------------------

def test_plan_and_read_back(api, day):
    api.post("/api/plans", item_plan(day(1), 3))
    api.post("/api/plans", item_plan(day(9), 1))
    found = plans(api, day(0), day(7))
    assert [(e["day"], e["amount"]) for e in found] == [(day(1), 3)]


def test_reading_needs_a_range(api, day):
    api.get("/api/plans", status=400)
    api.get(f"/api/plans?from={day(0)}", status=400)


def test_bad_plans(api, day):
    api.post("/api/plans", item_plan("tomorrow", 3), status=400)
    api.post("/api/plans", item_plan(day(1), 51), status=400)
    api.post("/api/plans", item_plan(day(1), 3, item=999), status=404)
    api.post("/api/plans", {**item_plan(day(1), 3), "scope": "week"}, status=400)
    # Only a task can be planned as something to tick off.
    api.post("/api/plans", {**item_plan(day(1), None), "measure": "tick"}, status=400)


def test_task_plans(api, day):
    task = api.post("/api/tasks", {"title": "Essay"})["id"]
    api.post("/api/plans", {"day": day(1), "scope": "task", "task_id": task, "measure": "tick"})
    # Recorded work belongs to an item, so Pomodoros for a task need one.
    response = api.post("/api/plans", {"day": day(1), "scope": "task", "task_id": task,
                                       "measure": "pomodoros", "amount": 2}, status=400)
    assert response["error"] == "Choose what this task counts under first"


def test_timed_plans(api, day):
    # 23:30 to 01:00 is stored as minutes from the start of the day: 1410 to 1500.
    new = api.post("/api/plans", {**item_plan(day(1), None), "measure": "minutes",
                                  "start_min": 1410, "end_min": 1500})["id"]
    [entry] = plans(api, day(1), day(2))
    assert entry["id"] == new
    assert entry["amount"] == 90                 # as long as the block
    api.post("/api/plans", item_plan(day(1), 2, start_min=600, end_min=600), status=400)
    api.post("/api/plans", item_plan(day(1), 2, start_min=600), status=400)


def test_editing_keeps_what_is_left_out(api, day):
    new = api.post("/api/plans", item_plan(day(1), 3))["id"]
    api.patch(f"/api/plans/{new}", {"amount": 5})
    [entry] = plans(api, day(0), day(7))
    assert (entry["day"], entry["item_id"], entry["amount"]) == (day(1), GENERAL_STUDY, 5)
    api.delete(f"/api/plans/{new}")
    assert plans(api, day(0), day(7)) == []


# ---- goals --------------------------------------------------------------------

def test_bad_goals(api):
    api.post("/api/goals", {"target": 4, "scope": "week"}, status=400)
    api.post("/api/goals", {"target": 4, "scope": "group"}, status=400)              # which group?
    api.post("/api/goals", {"target": 4, "scope": "group", "scope_id": 999}, status=404)
    api.post("/api/goals", {"target": 51}, status=400)                               # Pomodoros: 1 to 50
    api.post("/api/goals", {"target": 4, "measure": "minutes"}, status=400)          # minutes: 5 or more
    api.post("/api/goals", {"target": 4, "days": 0}, status=400)
    api.post("/api/goals", {"target": 4, "per_week": 8}, status=400)
    api.post("/api/goals", {"target": 4, "auto_plan": "yes"}, status=400)


def test_goal_fills_in_the_plan(api, day):
    api.post("/api/goals", {"scope": "group", "scope_id": STUDIES, "target": 4})
    assert amounts(api, day(1)) == {("group", STUDIES, True): 4}
    # Not the past: those days already happened.
    assert amounts(api, day(-1)) == {}


def test_goal_only_fills_its_weekdays(api, day):
    api.post("/api/goals", {"scope": "group", "scope_id": STUDIES, "target": 4, "days": MONDAY})
    filled = {e["day"] for e in plans(api, day(0), day(14))}
    assert filled and all(date.fromisoformat(d).weekday() == 0 for d in filled)


def test_goals_that_dont_fill_the_plan(api, day):
    api.post("/api/goals", {"target": 4})                                            # everything
    api.post("/api/goals", {"scope": "item", "scope_id": CLEANING, "target": 1, "per_week": 3})
    api.post("/api/goals", {"scope": "group", "scope_id": STUDIES, "target": 4, "auto_plan": False})
    assert plans(api, day(0), day(14)) == []


def test_filling_has_a_limit(api, day):
    api.post("/api/goals", {"scope": "group", "scope_id": STUDIES, "target": 4})
    assert len(plans(api, day(0), day(200))) == 62


def test_a_deleted_goal_entry_stays_deleted(api, day):
    api.post("/api/goals", {"scope": "group", "scope_id": STUDIES, "target": 4})
    [entry] = plans(api, day(1), day(2))
    api.delete(f"/api/plans/{entry['id']}")
    assert plans(api, day(1), day(2)) == []


def test_specific_plans_take_from_the_goal_once(api, day):
    api.post("/api/goals", {"scope": "group", "scope_id": STUDIES, "target": 4})
    plans(api, day(1), day(2))                                    # the goal fills the day

    # 2 × General study is part of Studies, so the goal's entry drops to 2.
    specific = api.post("/api/plans", item_plan(day(1), 2))["id"]
    assert amounts(api, day(1)) == {("group", STUDIES, True): 2, ("item", GENERAL_STUDY, False): 2}

    # Deleting it gives nothing back.
    api.delete(f"/api/plans/{specific}")
    assert amounts(api, day(1)) == {("group", STUDIES, True): 2}

    # Taking all that's left removes the goal's entry.
    api.post("/api/plans", item_plan(day(1), 3))
    assert amounts(api, day(1)) == {("item", GENERAL_STUDY, False): 3}


def test_plans_made_before_the_goal_count(api, day):
    api.post("/api/plans", item_plan(day(1), 3))
    api.post("/api/goals", {"scope": "group", "scope_id": STUDIES, "target": 4})
    assert amounts(api, day(1)) == {("group", STUDIES, True): 1, ("item", GENERAL_STUDY, False): 3}


def test_unrelated_plans_dont_take(api, day):
    api.post("/api/goals", {"scope": "group", "scope_id": STUDIES, "target": 4})
    plans(api, day(1), day(2))
    api.post("/api/plans", item_plan(day(1), 2, item=CLEANING))                     # another group
    api.post("/api/plans", {"day": day(1), "scope": "group", "group_id": STUDIES,   # the same group:
                            "measure": "pomodoros", "amount": 2})                    # planned on top
    api.post("/api/plans", {**item_plan(day(1), None), "measure": "minutes", "amount": 30})  # minutes
    assert amounts(api, day(1))[("group", STUDIES, True)] == 4


def test_splitting_can_skip_taking(api, day):
    api.post("/api/goals", {"scope": "group", "scope_id": STUDIES, "target": 4})
    plans(api, day(1), day(2))
    api.post("/api/plans", item_plan(day(1), 2, take_from_goals=False))
    assert amounts(api, day(1))[("group", STUDIES, True)] == 4


def test_changing_a_goal_updates_its_untouched_entries(api, day):
    goal = api.post("/api/goals", {"scope": "group", "scope_id": STUDIES, "target": 4})["id"]
    by_day = {e["day"]: e for e in plans(api, day(1), day(3))}
    # The entry for the day after tomorrow is changed by hand, so it's mine now.
    api.patch(f"/api/plans/{by_day[day(2)]['id']}", {"amount": 1})

    api.patch(f"/api/goals/{goal}", {"scope": "group", "scope_id": STUDIES, "target": 6})

    assert amounts(api, day(1)) == {("group", STUDIES, True): 6}
    assert amounts(api, day(2)) == {("group", STUDIES, False): 1}


def test_deleting_a_goal(api, day):
    goal = api.post("/api/goals", {"scope": "group", "scope_id": STUDIES, "target": 4})["id"]
    by_day = {e["day"]: e for e in plans(api, day(1), day(3))}
    api.patch(f"/api/plans/{by_day[day(2)]['id']}", {"start_min": 600, "end_min": 700})

    api.delete(f"/api/goals/{goal}")

    assert amounts(api, day(1)) == {}
    assert amounts(api, day(2)) == {("group", STUDIES, False): 4}
    assert api.bootstrap()["goals"] == []
