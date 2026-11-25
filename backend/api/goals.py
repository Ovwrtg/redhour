"""Daily goals: a minimum per day, of what, on which weekdays.

A goal is measured in finished Pomodoros, or in minutes of any recorded work
(stopwatch runs and Pomodoros alike). It applies on fixed weekdays, or, with
per_week set, on any N days of the week. With auto_plan on, it adds its own
entry to the planner on its days. See DESIGN.md.
"""
from ..checks import ApiError, int_in, require
from .plans import release_goal_plans


def clean_goal(db, body):
    scope = body.get("scope", "all")
    if scope not in ("all", "group", "item"):
        raise ApiError(400, "Invalid goal scope")
    measure = body.get("measure", "pomodoros")
    if measure not in ("pomodoros", "minutes"):
        raise ApiError(400, "measure must be pomodoros or minutes")
    scope_id = None
    if scope != "all":
        scope_id = int_in(body.get("scope_id"), 1, 2**53, "scope_id")
        require(db, "item_groups" if scope == "group" else "items", scope_id)
    if measure == "pomodoros":
        target = int_in(body.get("target"), 1, 50, "Pomodoros per day")
    else:
        target = int_in(body.get("target"), 5, 24 * 60, "Minutes per day")
    per_week = body.get("per_week")
    if per_week is not None:
        int_in(per_week, 1, 7, "Days a week")
    auto_plan = body.get("auto_plan", True)
    if not isinstance(auto_plan, bool):
        raise ApiError(400, "auto_plan must be true or false")
    return (
        target,
        scope,
        scope_id,
        # One bit per weekday, Monday first, so 127 means every day.
        int_in(body.get("days", 127), 1, 127, "Days"),
        measure,
        per_week,
        int(auto_plan),
    )


def create_goal(db, body, _query):
    cursor = db.execute(
        "INSERT INTO goals (target, scope, scope_id, days, measure, per_week, auto_plan) VALUES (?, ?, ?, ?, ?, ?, ?)",
        clean_goal(db, body),
    )
    return {"id": cursor.lastrowid}


def update_goal(db, body, _query, goal_id):
    goal = require(db, "goals", goal_id)
    values = clean_goal(db, body)
    # The plans it added that you haven't touched come back matching the new goal.
    release_goal_plans(db, goal)
    db.execute(
        "UPDATE goals SET target = ?, scope = ?, scope_id = ?, days = ?, measure = ?, per_week = ?, auto_plan = ? "
        "WHERE id = ?",
        (*values, goal_id),
    )
    return {"ok": True}


def delete_goal(db, _body, _query, goal_id):
    release_goal_plans(db, require(db, "goals", goal_id), forget=True)
    db.execute("DELETE FROM goals WHERE id = ?", (goal_id,))
    return {"ok": True}


ROUTES = [
    ("POST", r"/api/goals", create_goal),
    ("PATCH", r"/api/goals/(\d+)", update_goal),
    ("DELETE", r"/api/goals/(\d+)", delete_goal),
]
