"""The demo's made-up data: a junior software engineer's last year with Redhour.

Made fresh for each demo sandbox (see sandboxes.py), always relative to the moment it's
made and in the visitor's time zone, so the demo never looks out of date. The random
numbers always start from the same seed, so every visitor sees the same story, just
moved to their own dates.

    items     Work (Feature work, Code review, Bug fixing, Documentation), Learning
              (German, AWS certification) and Personal (Exercise, Reading). They replace
              the groups a new copy of Redhour starts with.
    history   about a year: work on weekdays, German most evenings, AWS and reading at
              weekends, Exercise timed with the stopwatch, some notes. Today follows a
              fixed, varied day (TODAY), always a working day, up to the visit
    goals     6 Pomodoros of Work on weekdays (it fills the planner), and 30 minutes of
              German on any 4 days a week
    tasks     in the inbox and all four boxes, some done, with Pomodoros counted on them
    plans     the past week, today and the next working day, some at set times
    settings  the Today panel open and Feature work on the timer, so there's something
              to see straight away
"""
import os
import random
import uuid
from datetime import date, datetime, time, timedelta

from .api.settings import study_today, write_setting

WEEKDAYS = 0b0011111            # one bit per weekday, Monday first: Monday to Friday
GROUPS = [                      # (group, color, its items)
    ("Work", 1, ["Feature work", "Code review", "Bug fixing", "Documentation"]),
    ("Learning", 4, ["German", "AWS certification"]),
    ("Personal", 2, ["Exercise", "Reading"]),
]
# Today isn't left to chance: a full, varied day that fits today's plans (see add_plans),
# so the Today panel has something to show whenever someone visits. Only what has already
# ended by the visit is added. (start hour, minute, minutes, item, note, mode)
TODAY = [
    (7, 30, 25, "German", "Vocabulary", "pomodoro"),
    (8, 30, 25, "Bug fixing", "Timezone bug", "pomodoro"),
    (9, 0, 25, "Feature work", "Search filters", "pomodoro"),
    (9, 30, 25, "Feature work", "", "pomodoro"),
    (10, 5, 50, "Documentation", "API docs", "pomodoro"),
    (11, 0, 25, "Code review", "Search page PR", "pomodoro"),
    (12, 20, 25, "Reading", "", "pomodoro"),
    (14, 0, 50, "Feature work", "Unit tests", "pomodoro"),
    (15, 0, 25, "Code review", "", "pomodoro"),
    (15, 35, 25, "Bug fixing", "", "pomodoro"),
    (16, 15, 25, "AWS certification", "IAM", "pomodoro"),
    (17, 30, 25, "German", "Dativ", "pomodoro"),
    (18, 30, 45, "Exercise", "", "stopwatch"),
    (20, 30, 25, "Reading", "", "pomodoro"),
]
NOTES = {
    "Feature work": ["Search filters", "Unit tests", "Refactoring the parser", "Pairing with Ana"],
    "Code review": ["Search page PR", "Two small PRs"],
    "Bug fixing": ["Flaky test", "CSV export", "Timezone bug"],
    "Documentation": ["API docs", "README for the new service"],
    "German": ["Lesson 12", "Dativ", "Vocabulary"],
    "AWS certification": ["Practice questions", "IAM", "S3 and storage"],
}


def next_workday(day):
    """The next Monday-to-Friday day after this one."""
    day += timedelta(days=1)
    while day.weekday() >= 5:
        day += timedelta(days=1)
    return day


def add_demo_data(db):
    rng = random.Random(7)
    zone = db.folder.now().tzinfo
    now = db.folder.now()
    today = date.fromisoformat(study_today(db))

    def at(day, hour, minute=0):
        """A time on one of the demo's days, where the visitor is."""
        return datetime.combine(day, time(hour, minute), tzinfo=zone)

    # For screenshots, on Minerva only: REDHOUR_DEMO_DAY_UNTIL=16:45 ends today's story at
    # 16:45, whatever the time really is, so the Today panel looks the same every time.
    # (If it's really earlier than that, the real time wins: no work from the future.)
    until = os.environ.get("REDHOUR_DEMO_DAY_UNTIL")
    if until:
        hour, minute = (int(part) for part in until.split(":"))
        now = min(now, at(today, hour, minute))

    def ms(moment):
        return int(moment.timestamp() * 1000)

    ids = add_items(db)
    history = add_history(db, rng, ids, today, now, at, ms)
    goal = add_goals(db, ids)
    tasks = add_tasks(db, ids, today, now, ms)
    link_sessions_to_tasks(db, ids, tasks, today, history)
    add_plans(db, ids, tasks, goal, today)
    write_setting(db, "dayPanelOpen", True)
    write_setting(db, "lastItemId", ids["Feature work"])


def add_items(db):
    """The demo's own groups and items, by name, instead of the first-run ones."""
    db.execute("DELETE FROM items")
    db.execute("DELETE FROM item_groups")
    ids = {}
    for group, color, items in GROUPS:
        ids[group] = db.execute("INSERT INTO item_groups (name, color) VALUES (?, ?)", (group, color)).lastrowid
        for name in items:
            ids[name] = db.execute(
                "INSERT INTO items (group_id, name) VALUES (?, ?)", (ids[group], name)
            ).lastrowid
    return ids


def add_session(db, item_id, start, end, planned, focus, mode="pomodoro", note="", task_id=None):
    db.execute(
        "INSERT INTO sessions (client_id, item_id, started_at, ended_at, planned_seconds, focus_seconds, "
        "completed, note, task_id, mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (uuid.uuid4().hex, item_id, start, end, planned, focus,
         int(mode == "pomodoro" and focus >= planned), note, task_id, mode),
    )


def add_history(db, rng, ids, today, now, at, ms):
    """About a year of recorded work, up to the visitor's present moment.
    Returns {day: [(session start in ms, item id)]} for the last week."""
    names = {item_id: name for name, item_id in ids.items()}
    work = ["Feature work"] * 5 + ["Code review"] * 2 + ["Bug fixing"] * 2 + ["Documentation"]
    recent = {}
    # When the day's last session ended: the next block can't start before it, so no two
    # sessions ever overlap (one timer runs at a time in the real app too).
    busy_until = None

    def block(day, clock, count, choices, lengths, days_ago):
        """A run of Pomodoros starting at clock (or after the last one), with breaks."""
        nonlocal busy_until
        if busy_until and clock < busy_until:
            clock = busy_until + timedelta(minutes=10)
        for _ in range(count):
            planned = rng.choice(lengths) * 60
            focus = planned + rng.choice([0, 0, 0, 120, 300])
            if rng.random() < 0.08:                         # an unfinished one
                focus = rng.randint(5, planned // 60 - 1) * 60
            end = clock + timedelta(seconds=focus)
            if end > now:
                return
            item = ids[rng.choice(choices)]
            note = rng.choice(NOTES.get(names[item], [""])) if rng.random() < 0.15 else ""
            add_session(db, item, ms(clock), ms(end), planned, focus, note=note)
            if days_ago <= 6:
                recent.setdefault(day, []).append((ms(clock), item))
            busy_until = end
            clock = end + timedelta(minutes=rng.choice([5, 5, 10, 15]))

    for days_ago in range(340, 0, -1):
        day = today - timedelta(days=days_ago)
        busy_until = None
        if day.weekday() >= 5:
            if rng.random() < 0.5:
                block(day, at(day, 10, rng.randrange(60)), rng.randint(1, 3),
                      ["AWS certification", "Reading"], [25, 50], days_ago)
        # A day off now and then.
        elif rng.random() > 0.08:
            start = at(day, rng.choice([8, 9, 9, 10]), rng.randrange(60))
            block(day, start, rng.randint(2, 4), work, [25, 25, 50], days_ago)
            block(day, at(day, 14, rng.randrange(30)), rng.randint(1, 4), work, [25, 25, 50], days_ago)
        # Exercise (timed with the stopwatch: it isn't a Pomodoro), then German most evenings.
        if rng.random() < 0.45:
            start = at(day, 18, rng.randrange(0, 50, 5))
            if busy_until and start < busy_until:
                start = busy_until + timedelta(minutes=10)
            minutes = rng.choice([30, 35, 40, 45, 55])
            end = start + timedelta(minutes=minutes)
            if end <= now:
                add_session(db, ids["Exercise"], ms(start), ms(end), minutes * 60, minutes * 60, mode="stopwatch")
                busy_until = end
        if rng.random() < 0.6:
            block(day, at(day, 20, rng.randrange(30)), rng.randint(1, 2), ["German"], [25], days_ago)

    for hour, minute, minutes, item, note, mode in TODAY:
        start = at(today, hour, minute)
        end = start + timedelta(minutes=minutes)
        if end > now:
            break
        add_session(db, ids[item], ms(start), ms(end), minutes * 60, minutes * 60, mode=mode, note=note)
        recent.setdefault(today, []).append((ms(start), ids[item]))
    return recent


def add_goals(db, ids):
    """Returns the id of the goal that fills the planner."""
    work = db.execute(
        "INSERT INTO goals (target, scope, scope_id, days, measure, auto_plan) "
        "VALUES (6, 'group', ?, ?, 'pomodoros', 1)", (ids["Work"], WEEKDAYS)
    ).lastrowid
    db.execute(
        "INSERT INTO goals (target, scope, scope_id, days, measure, per_week, auto_plan) "
        "VALUES (30, 'item', ?, 127, 'minutes', 4, 0)", (ids["German"],)
    )
    return work


def add_tasks(db, ids, today, now, ms):
    """Returns the task ids, by title."""
    def due(days):
        return (today + timedelta(days=days)).isoformat()

    tasks = {}
    next_day = next_workday(today).isoformat()
    # (box, title, item, due date, estimate in Pomodoros, done how many days ago)
    for position, (box, title, item, due_day, estimate, done_ago) in enumerate([
        (1, "Review the pull request for the search page", "Code review", due(0), 1, None),
        (1, "Fix the login timeout bug", "Bug fixing", next_day, 2, None),
        (2, "Prepare the sprint demo", "Feature work", next_day, 3, None),
        (2, "Write the API design doc", "Documentation", due(7), 4, None),
        (2, "AWS practice exam", "AWS certification", due(10), 3, None),
        (2, "Plan next week", None, None, None, None),
        (3, "Answer the team survey", None, due(0), None, None),
        (3, "Book the dentist", None, None, None, None),
        (4, "Clean up old Git branches", None, None, None, None),
        (0, "Buy a new keyboard", None, None, None, None),
        (0, "Look up German courses for spring", None, None, None, None),
        (2, "Add filters to the search page", "Feature work", due(-2), 4, 2),
        (1, "Fix the broken CSV export", "Bug fixing", due(-1), 1, 1),
    ]):
        done_at = ms(now - timedelta(days=done_ago)) if done_ago is not None else None
        tasks[title] = db.execute(
            "INSERT INTO tasks (title, quadrant, position, item_id, done, done_at, due_day, estimate) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (title, box, position, ids.get(item), int(done_at is not None), done_at, due_day, estimate),
        ).lastrowid
    return tasks


def link_sessions_to_tasks(db, ids, tasks, today, history):
    """Some recent Pomodoros were for a task, so the task shows them: at most `most`
    of them, so the count looks right next to the task's estimate."""
    for task, item, days, most in [
        ("Add filters to the search page", "Feature work", range(2, 7), 5),
        ("Fix the broken CSV export", "Bug fixing", range(1, 4), 2),
        ("Prepare the sprint demo", "Feature work", range(0, 2), 2),
        ("Fix the login timeout bug", "Bug fixing", range(0, 1), 1),
    ]:
        starts = [start for days_ago in days for start, item_id in history.get(today - timedelta(days=days_ago), [])
                  if item_id == ids[item]][-most:]
        db.executemany("UPDATE sessions SET task_id = ? WHERE started_at = ?", [(tasks[task], s) for s in starts])


def add_plans(db, ids, tasks, goal, today):
    """The past week as the goal planned it, plus timed plans for today and tomorrow.
    The goal fills in today and later by itself when the planner is opened."""
    def plan(day, scope, target, measure, amount=None, start=None, end=None, goal_id=None, position=1):
        column = {"group": "group_id", "item": "item_id", "task": "task_id"}[scope]
        db.execute(
            f"INSERT INTO plan_entries (day, scope, {column}, measure, amount, position, start_min, end_min, goal_id) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (day.isoformat(), scope, target, measure, amount, position, start, end, goal_id),
        )

    for days_ago in range(1, 7):
        day = today - timedelta(days=days_ago)
        if day.weekday() < 5:
            plan(day, "group", ids["Work"], "pomodoros", 6, goal_id=goal, position=0)
            db.execute("INSERT INTO goal_plan_days (goal_id, day) VALUES (?, ?)", (goal, day.isoformat()))
        if days_ago in (2, 4):
            plan(day, "item", ids["Exercise"], "minutes", 45, 18 * 60, 18 * 60 + 45)

    tomorrow = next_workday(today)
    # Times are minutes after midnight: 540 is 9:00.
    plan(today, "item", ids["Feature work"], "pomodoros", 2, 540, 600)
    plan(today, "task", tasks["Review the pull request for the search page"], "pomodoros", 1, 660, 690)
    plan(today, "item", ids["German"], "minutes", 30, 1050, 1080)
    plan(today, "item", ids["Exercise"], "minutes", 45, 1110, 1155)
    plan(today, "task", tasks["Answer the team survey"], "tick")
    plan(tomorrow, "task", tasks["Prepare the sprint demo"], "pomodoros", 2, 540, 600)
    plan(tomorrow, "task", tasks["Fix the login timeout bug"], "pomodoros", 2, 630, 690)
    plan(tomorrow, "task", tasks["Plan next week"], "tick")
