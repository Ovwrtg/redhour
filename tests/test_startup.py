"""Getting a data folder ready: the first run, restarts, demo data, and old databases.

These call the startup code directly and look inside the database with SQL.
"""
from datetime import datetime

from backend.config import Config
from backend.db import SCHEMA, connect
from backend.startup import initialize


def count(table):
    db = connect()
    try:
        return db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
    finally:
        db.close()


def test_first_run(data_dir):
    initialize(data_dir, demo=False)
    assert (data_dir / "pomodoro.db").exists()
    assert (data_dir / "backgrounds").is_dir()
    assert (count("item_groups"), count("items"), count("presets"), count("sessions")) == (2, 2, 3, 0)


def test_deleted_defaults_dont_come_back(data_dir):
    initialize(data_dir, demo=False)
    db = connect()
    with db:
        db.execute("DELETE FROM presets")
    db.close()
    initialize(data_dir, demo=False)            # a restart
    assert count("presets") == 0


def test_demo_data(data_dir):
    initialize(data_dir, demo=True)
    db = connect()
    sessions = db.execute("SELECT * FROM sessions").fetchall()
    items = {row["name"] for row in db.execute("SELECT name FROM items")}
    db.close()
    assert len(sessions) > 300                   # about a year of them
    now = datetime.now().timestamp() * 1000
    assert all(row["ended_at"] <= now for row in sessions)
    assert {"Calculus", "Physics", "English", "Exercise"} <= items


def test_old_plans_are_upgraded(data_dir):
    """Plans used to be "N Pomodoros of an item". Opening such a database must convert
    them without losing anything."""
    data_dir.mkdir()
    Config.db_path = data_dir / "pomodoro.db"
    db = connect()
    with db:
        db.executescript(SCHEMA)
        db.execute(
            "CREATE TABLE plan_entries (id INTEGER PRIMARY KEY, day TEXT NOT NULL, "
            "item_id INTEGER NOT NULL, task_id INTEGER, pomodoros INTEGER NOT NULL, "
            "position INTEGER NOT NULL DEFAULT 0)"
        )
        db.execute("INSERT INTO item_groups (id, name) VALUES (1, 'Studies')")
        db.execute("INSERT INTO items (id, group_id, name) VALUES (1, 1, 'General study')")
        db.execute("INSERT INTO tasks (id, title, quadrant) VALUES (1, 'Essay', 0)")
        db.execute("INSERT INTO plan_entries VALUES (1, '2026-11-01', 1, NULL, 3, 1)")
        db.execute("INSERT INTO plan_entries VALUES (2, '2026-11-01', 1, 1, 2, 2)")
    db.close()

    initialize(data_dir, demo=False)

    db = connect()
    entries = [dict(row) for row in db.execute("SELECT * FROM plan_entries ORDER BY id")]
    task_item = db.execute("SELECT item_id FROM tasks WHERE id = 1").fetchone()[0]
    db.close()
    assert [(e["scope"], e["item_id"], e["task_id"], e["measure"], e["amount"]) for e in entries] == [
        ("item", 1, None, "pomodoros", 3),
        ("task", None, 1, "pomodoros", 2),
    ]
    # The task keeps the item it was planned under.
    assert task_item == 1
