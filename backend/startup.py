"""Getting the data folder ready when the server starts."""
import random
import uuid
from datetime import timedelta

from .api.plans import take_from_goals
from .api.settings import study_today, write_setting
from .db import connect, create_tables


def initialize(folder, demo):
    """Makes a DataFolder ready to use: creates it if needed, then its tables and
    first-run contents. Safe to run again on a folder that's already set up."""
    folder.backgrounds_dir.mkdir(parents=True, exist_ok=True)
    db = connect(folder)
    try:
        with db:
            db.execute("PRAGMA journal_mode = WAL")
            create_tables(db)
            # The marker keeps defaults from returning after you delete them.
            if not db.execute("SELECT 1 FROM settings WHERE key = 'seeded'").fetchone():
                add_defaults(db)
                if demo:
                    add_demo_sessions(db)
                write_setting(db, "seeded", True)
            # Once: plans made before "taking from the goal" existed get the same treatment,
            # so a goal's entry doesn't sit on top of the specific plans that cover it.
            if not db.execute("SELECT 1 FROM settings WHERE key = 'goalPlansTaken'").fetchone():
                for row in db.execute(
                    "SELECT id FROM plan_entries WHERE goal_id IS NULL AND day >= ? ORDER BY day, id", (study_today(db),)
                ).fetchall():
                    take_from_goals(db, row["id"])
                write_setting(db, "goalPlansTaken", True)
    finally:
        db.close()


def add_defaults(db):
    studies = db.execute("INSERT INTO item_groups (name, color) VALUES ('Studies', 1)").lastrowid
    personal = db.execute("INSERT INTO item_groups (name, color) VALUES ('Personal', 2)").lastrowid
    db.execute("INSERT INTO items (group_id, name) VALUES (?, 'General study')", (studies,))
    db.execute("INSERT INTO items (group_id, name) VALUES (?, 'Cleaning')", (personal,))
    db.executemany(
        "INSERT INTO presets (focus_min, break_min) VALUES (?, ?)",
        [(25, 5), (45, 5), (50, 10)],
    )


def add_demo_sessions(db):
    """About a year of made-up sessions, for trying the Stats page."""
    groups = {name: db.execute("SELECT id FROM item_groups WHERE name = ?", (name,)).fetchone()[0]
              for name in ("Studies", "Personal")}
    study = [db.execute("SELECT id FROM items WHERE name = 'General study'").fetchone()[0]]
    personal = [db.execute("SELECT id FROM items WHERE name = 'Cleaning'").fetchone()[0]]
    for name in ("Calculus", "Physics", "English"):
        study.append(db.execute(
            "INSERT INTO items (group_id, name) VALUES (?, ?)", (groups["Studies"], name)
        ).lastrowid)
    personal.append(db.execute(
        "INSERT INTO items (group_id, name) VALUES (?, 'Exercise')", (groups["Personal"],)
    ).lastrowid)

    rng = random.Random(7)
    # In the visitor's time zone, so the made-up work happens at sensible hours for them.
    now = db.folder.now().replace(second=0, microsecond=0)
    for days_ago in range(340, -1, -1):
        day = now - timedelta(days=days_ago)
        if rng.random() < (0.35 if day.weekday() >= 5 else 0.12):
            continue
        clock = day.replace(hour=rng.choice([8, 9, 10, 15, 16, 20]), minute=rng.randrange(60))
        for _ in range(rng.randint(1, 7)):
            planned = rng.choice([25, 45, 50]) * 60
            focus = planned + rng.choice([0, 0, 0, 120, 300, 600])
            if rng.random() < 0.1:
                focus = rng.randint(5, planned // 60 - 1) * 60
            end = clock + timedelta(seconds=focus)
            if end > now:
                break
            items = personal if rng.random() < 0.2 else study
            db.execute(
                "INSERT INTO sessions (client_id, item_id, started_at, ended_at, planned_seconds, "
                "focus_seconds, completed, note) VALUES (?, ?, ?, ?, ?, ?, ?, '')",
                (uuid.uuid4().hex, rng.choice(items), int(clock.timestamp() * 1000),
                 int(end.timestamp() * 1000), planned, focus, int(focus >= planned)),
            )
            clock = end + timedelta(minutes=rng.choice([5, 10, 15, 40]))
