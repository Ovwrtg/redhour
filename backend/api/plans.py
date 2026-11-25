"""The planner.

A plan entry says what you intend to do on a day:

    scope    what it's about: a group, an item or a task
    measure  how it's counted: "pomodoros" (finished Pomodoros), "minutes" (any
             recorded time) or "tick" (a task being ticked off; tasks only)
    amount   how many Pomodoros or minutes; empty for a tick

Days are "YYYY-MM-DD" keys, like the Stats page uses. An entry can also have a
time, stored as minutes after midnight at the start of its day. A day runs until
the day-start hour the next night (2 AM by default), so a block from 23:30 to
01:00 is stored as 1410 to 1500. See DESIGN.md for how recorded work is matched
to plans.

Goals with "Add to the planner" turned on put their own entry on each day they
apply to, from today on (see fill_from_goals).
"""
from datetime import date, timedelta

from ..checks import ApiError, clean_day, int_in, require
from ..db import rows
from .settings import study_today

# A day can start as late as 06:00, so times can run to 06:00 the next morning.
LAST_MINUTE = 30 * 60
# How far ahead goals fill in the plan in one request, as a safety limit.
FILL_DAYS = 62
SCOPES = ("group", "item", "task")
MEASURES = ("pomodoros", "minutes", "tick")
FIELDS = ("day", "scope", "group_id", "item_id", "task_id", "measure", "amount", "start_min", "end_min")


def clean_times(start, end):
    """(start_min, end_min): both numbers, or both None for no time."""
    if start is None and end is None:
        return None, None
    start = int_in(start, 0, LAST_MINUTE - 1, "Start time")
    end = int_in(end, 1, LAST_MINUTE, "End time")
    if end <= start:
        raise ApiError(400, "The end time must be after the start time")
    return start, end


def clean_entry(db, fields):
    """Checks a whole entry and returns its values in FIELDS order."""
    day = clean_day(fields.get("day"))
    scope = fields.get("scope")
    if scope not in SCOPES:
        raise ApiError(400, "scope must be group, item or task")
    measure = fields.get("measure")
    if measure not in MEASURES:
        raise ApiError(400, "measure must be pomodoros, minutes or tick")

    # Only the id that matches the scope is kept.
    group_id = item_id = task_id = None
    if scope == "group":
        group_id = int_in(fields.get("group_id"), 1, 2**53, "group_id")
        require(db, "item_groups", group_id)
    elif scope == "item":
        item_id = int_in(fields.get("item_id"), 1, 2**53, "item_id")
        require(db, "items", item_id)
    else:
        task_id = int_in(fields.get("task_id"), 1, 2**53, "task_id")
        task = require(db, "tasks", task_id)
        # Recorded work always belongs to an item, so a task planned in Pomodoros
        # or time needs one. The page asks for it first ("what does this count under?").
        if measure != "tick" and task["item_id"] is None:
            raise ApiError(400, "Choose what this task counts under first")

    start, end = clean_times(fields.get("start_min"), fields.get("end_min"))
    if measure == "tick":
        if scope != "task":
            raise ApiError(400, "Only tasks can be planned to tick off")
        amount = None
    elif measure == "minutes" and start is not None:
        # A timed plan in minutes is as long as its block.
        amount = end - start
    elif measure == "minutes":
        amount = int_in(fields.get("amount"), 5, 24 * 60, "Minutes")
    else:
        amount = int_in(fields.get("amount"), 1, 50, "Pomodoros")
    return day, scope, group_id, item_id, task_id, measure, amount, start, end


# ---- taking from goals' entries --------------------------------------------------
#
# A goal's entry ("4 × Studies") is the goal's suggestion for the day. Planning
# something more specific inside it ("2 × Calculus", an item of Studies) takes that much
# from it, once: deleting the specific plan later gives nothing back. See DESIGN.md.

def item_of(db, entry):
    """The item an entry is for, directly or through its task (None for a group)."""
    if entry["scope"] == "item":
        return entry["item_id"]
    if entry["scope"] == "task":
        row = db.execute("SELECT item_id FROM tasks WHERE id = ?", (entry["task_id"],)).fetchone()
        return row["item_id"] if row else None
    return None


def is_part_of(db, broad, entry):
    """Whether entry plans something strictly inside broad, in the same measure: an item
    or task of broad's group, or a task of broad's item. Something of the same kind (your
    own "2 × Studies" next to the goal's) isn't part of it: that's planned on top."""
    if broad["measure"] != entry["measure"] or entry["measure"] == "tick":
        return False
    if broad["scope"] == "item":
        return entry["scope"] == "task" and item_of(db, entry) == broad["item_id"]
    if broad["scope"] == "group" and entry["scope"] in ("item", "task"):
        item = item_of(db, entry)
        row = db.execute("SELECT group_id FROM items WHERE id = ?", (item,)).fetchone() if item else None
        return row is not None and row["group_id"] == broad["group_id"]
    return False


def take_from_goals(db, entry_id):
    """Takes a new or moved entry's amount from the goal entries of its day that it's part
    of, most specific first. A goal entry that reaches 0 is removed."""
    entry = db.execute("SELECT * FROM plan_entries WHERE id = ?", (entry_id,)).fetchone()
    left = entry["amount"] or 0
    goal_entries = db.execute(
        "SELECT * FROM plan_entries WHERE day = ? AND goal_id IS NOT NULL AND id != ?", (entry["day"], entry_id)
    ).fetchall()
    for goal_entry in sorted(goal_entries, key=lambda row: 0 if row["scope"] == "item" else 1):
        if left <= 0:
            break
        if not is_part_of(db, goal_entry, entry):
            continue
        take = min(left, goal_entry["amount"])
        left -= take
        if take >= goal_entry["amount"]:
            db.execute("DELETE FROM plan_entries WHERE id = ?", (goal_entry["id"],))
        else:
            db.execute("UPDATE plan_entries SET amount = ? WHERE id = ?", (goal_entry["amount"] - take, goal_entry["id"]))


# ---- goals filling in the plan ------------------------------------------------

def goal_entry_values(goal):
    """What a goal's plan entry looks like: (scope, group_id, item_id, measure, amount)."""
    scope = goal["scope"]
    return (
        scope,
        goal["scope_id"] if scope == "group" else None,
        goal["scope_id"] if scope == "item" else None,
        goal["measure"],
        goal["target"],
    )


def fill_from_goals(db, start, end):
    """Adds each goal's entry to the days from start to end it applies to, today and later.

    Each goal fills each day only once (goal_plan_days remembers it), so an entry you
    delete stays deleted. Goals for "everything" and "any N days a week" don't fill
    the plan: there's no one thing, or no set day, to put there.
    """
    first = max(start, study_today(db))
    if first >= end:
        return
    goals = db.execute(
        "SELECT * FROM goals WHERE auto_plan = 1 AND per_week IS NULL AND scope != 'all'"
    ).fetchall()
    if not goals:
        return
    day = date.fromisoformat(first)
    stop = min(date.fromisoformat(end), day + timedelta(days=FILL_DAYS))
    while day < stop:
        key = day.isoformat()
        for goal in goals:
            # One bit per weekday, Monday first.
            if not goal["days"] & (1 << day.weekday()):
                continue
            added = db.execute(
                "INSERT OR IGNORE INTO goal_plan_days (goal_id, day) VALUES (?, ?)", (goal["id"], key)
            ).rowcount
            if not added:
                continue
            scope, group_id, item_id, measure, amount = goal_entry_values(goal)
            # Whatever is already planned more specifically that day comes off it first.
            shape = {"scope": scope, "group_id": group_id, "item_id": item_id, "measure": measure}
            amount -= sum(
                row["amount"] or 0
                for row in db.execute("SELECT * FROM plan_entries WHERE day = ?", (key,)).fetchall()
                if is_part_of(db, shape, row)
            )
            if amount <= 0:
                continue
            # Position 0 puts the goal's entry first in its day.
            cursor = db.execute(
                "INSERT INTO plan_entries (day, scope, group_id, item_id, task_id, measure, amount, position, "
                "goal_id) VALUES (?, ?, ?, ?, NULL, ?, ?, 0, ?)",
                (key, scope, group_id, item_id, measure, amount, goal["id"]),
            )
            # A goal for one item takes from a goal for its whole group, like any plan.
            take_from_goals(db, cursor.lastrowid)
        day += timedelta(days=1)


def release_goal_plans(db, goal, forget=False):
    """Takes back the entries a goal added for today and later that you haven't changed,
    so they come back matching the goal as it is now (or not at all, if it no longer
    fills the plan). Entries you edited or gave a time stay as they are.

    forget=True is for a deleted goal: it also lets go of everything else it added.
    """
    scope, group_id, item_id, measure, amount = goal_entry_values(goal)
    untouched = db.execute(
        "SELECT id, day FROM plan_entries WHERE goal_id = ? AND day >= ? AND start_min IS NULL "
        "AND scope = ? AND group_id IS ? AND item_id IS ? AND measure = ? AND amount = ?",
        (goal["id"], study_today(db), scope, group_id, item_id, measure, amount),
    ).fetchall()
    for entry in untouched:
        db.execute("DELETE FROM plan_entries WHERE id = ?", (entry["id"],))
        db.execute("DELETE FROM goal_plan_days WHERE goal_id = ? AND day = ?", (goal["id"], entry["day"]))
    if forget:
        db.execute("DELETE FROM goal_plan_days WHERE goal_id = ?", (goal["id"],))
        db.execute("UPDATE plan_entries SET goal_id = NULL WHERE goal_id = ?", (goal["id"],))


# ---- the API --------------------------------------------------------------------

def get_plans(db, _body, query):
    start = clean_day(query.get("from", [None])[0], "from")
    end = clean_day(query.get("to", [None])[0], "to")
    fill_from_goals(db, start, end)
    return rows(db.execute(
        "SELECT * FROM plan_entries WHERE day >= ? AND day < ? ORDER BY day, position, id", (start, end)
    ))


def create_plan(db, body, _query):
    values = clean_entry(db, body)
    last = db.execute("SELECT MAX(position) FROM plan_entries WHERE day = ?", (values[0],)).fetchone()[0]
    cursor = db.execute(
        f"INSERT INTO plan_entries ({', '.join(FIELDS)}, position) VALUES ({', '.join('?' * len(FIELDS))}, ?)",
        (*values, (last or 0) + 1),
    )
    # Splitting your own group entry passes take_from_goals: false. It only reshuffles
    # your own plan, so the goal's entry is left as it is.
    if body.get("take_from_goals", True) is not False:
        take_from_goals(db, cursor.lastrowid)
    return {"id": cursor.lastrowid}


def update_plan(db, body, _query, plan_id):
    # Fields left out keep their current values; the result is checked as a whole.
    current = dict(require(db, "plan_entries", plan_id))
    values = clean_entry(db, {**current, **{key: body[key] for key in FIELDS if key in body}})
    # An entry a goal added becomes yours once you change it: the goal leaves it alone.
    db.execute(
        f"UPDATE plan_entries SET {', '.join(f'{key} = ?' for key in FIELDS)}, goal_id = NULL WHERE id = ?",
        (*values, plan_id),
    )
    # Moving a plan to another day is like adding it there.
    if values[0] != current["day"] and body.get("take_from_goals", True) is not False:
        take_from_goals(db, plan_id)
    return {"ok": True}


def delete_plan(db, _body, _query, plan_id):
    require(db, "plan_entries", plan_id)
    db.execute("DELETE FROM plan_entries WHERE id = ?", (plan_id,))
    return {"ok": True}


ROUTES = [
    ("GET", r"/api/plans", get_plans),
    ("POST", r"/api/plans", create_plan),
    ("PATCH", r"/api/plans/(\d+)", update_plan),
    ("DELETE", r"/api/plans/(\d+)", delete_plan),
]
