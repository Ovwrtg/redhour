"""The database: one SQLite file holding everything the app stores."""
import sqlite3


# A plan entry is for a group, an item or a task (its scope), and is counted in
# Pomodoros, minutes or a tick (its measure). See DESIGN.md.
PLAN_ENTRIES_TABLE = """
CREATE TABLE IF NOT EXISTS plan_entries (
    id INTEGER PRIMARY KEY,
    day TEXT NOT NULL,
    scope TEXT NOT NULL,
    group_id INTEGER,
    item_id INTEGER,
    task_id INTEGER,
    measure TEXT NOT NULL,
    amount INTEGER,
    position INTEGER NOT NULL DEFAULT 0,
    start_min INTEGER,
    end_min INTEGER,
    goal_id INTEGER
)"""
PLAN_ENTRIES_INDEX = "CREATE INDEX IF NOT EXISTS plan_entries_day ON plan_entries(day)"

SCHEMA = """
CREATE TABLE IF NOT EXISTS item_groups (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    color INTEGER NOT NULL DEFAULT 1,
    archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY,
    group_id INTEGER NOT NULL REFERENCES item_groups(id),
    name TEXT NOT NULL,
    archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY,
    client_id TEXT UNIQUE,
    item_id INTEGER NOT NULL REFERENCES items(id),
    started_at INTEGER NOT NULL,
    ended_at INTEGER NOT NULL,
    planned_seconds INTEGER NOT NULL,
    focus_seconds INTEGER NOT NULL,
    completed INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    task_id INTEGER,
    mode TEXT NOT NULL DEFAULT 'pomodoro',
    pauses TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS sessions_started ON sessions(started_at);
CREATE TABLE IF NOT EXISTS presets (
    id INTEGER PRIMARY KEY,
    focus_min INTEGER NOT NULL,
    break_min INTEGER NOT NULL,
    long_break_min INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    quadrant INTEGER NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    item_id INTEGER,
    done INTEGER NOT NULL DEFAULT 0,
    done_at INTEGER,
    focus_mode TEXT NOT NULL DEFAULT 'pomodoro',
    due_day TEXT,
    estimate INTEGER
);
CREATE TABLE IF NOT EXISTS goals (
    id INTEGER PRIMARY KEY,
    target INTEGER NOT NULL,
    scope TEXT NOT NULL DEFAULT 'all',
    scope_id INTEGER,
    days INTEGER NOT NULL DEFAULT 127,
    measure TEXT NOT NULL DEFAULT 'pomodoros',
    per_week INTEGER,
    auto_plan INTEGER NOT NULL DEFAULT 1
);
-- Which days a goal has already added its plan to, so one you delete stays deleted.
CREATE TABLE IF NOT EXISTS goal_plan_days (
    goal_id INTEGER NOT NULL,
    day TEXT NOT NULL,
    PRIMARY KEY (goal_id, day)
);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


class Connection(sqlite3.Connection):
    """A database connection that also knows which data folder it belongs to, so the
    code that stores files (uploaded backgrounds) puts them next to the right database."""
    folder = None


def connect(folder):
    db = sqlite3.connect(folder.db_path, timeout=10, factory=Connection)
    db.folder = folder
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def rows(cursor):
    """Query results as plain dictionaries, ready to send as JSON."""
    return [dict(row) for row in cursor.fetchall()]


def add_missing_column(db, table, column, definition):
    existing = {row["name"] for row in db.execute(f"PRAGMA table_info({table})")}
    if column not in existing:
        db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def create_tables(db):
    db.executescript(SCHEMA)
    db.execute(PLAN_ENTRIES_TABLE)
    db.execute(PLAN_ENTRIES_INDEX)
    # Databases from earlier versions need the columns added since.
    add_missing_column(db, "presets", "long_break_min", "INTEGER NOT NULL DEFAULT 0")
    add_missing_column(db, "sessions", "task_id", "INTEGER")
    add_missing_column(db, "sessions", "mode", "TEXT NOT NULL DEFAULT 'pomodoro'")
    add_missing_column(db, "sessions", "pauses", "TEXT NOT NULL DEFAULT '[]'")
    add_missing_column(db, "plan_entries", "start_min", "INTEGER")
    add_missing_column(db, "plan_entries", "end_min", "INTEGER")
    add_missing_column(db, "tasks", "focus_mode", "TEXT NOT NULL DEFAULT 'pomodoro'")
    add_missing_column(db, "goals", "measure", "TEXT NOT NULL DEFAULT 'pomodoros'")
    add_missing_column(db, "goals", "per_week", "INTEGER")
    add_missing_column(db, "goals", "auto_plan", "INTEGER NOT NULL DEFAULT 1")
    add_missing_column(db, "tasks", "due_day", "TEXT")
    add_missing_column(db, "tasks", "estimate", "INTEGER")
    upgrade_plan_entries(db)
    add_missing_column(db, "plan_entries", "goal_id", "INTEGER")


def upgrade_plan_entries(db):
    """Moves plans from "N Pomodoros of an item" to scopes and measures.

    The old table required an item on every entry, which a plan for a whole
    group doesn't have, so the table is rebuilt rather than just extended.
    """
    existing = {row["name"] for row in db.execute("PRAGMA table_info(plan_entries)")}
    if "scope" in existing:
        return
    # A task planned before keeps the item it was planned under, as if Focus had asked.
    db.execute(
        "UPDATE tasks SET item_id = (SELECT plan_entries.item_id FROM plan_entries "
        "WHERE plan_entries.task_id = tasks.id LIMIT 1) "
        "WHERE item_id IS NULL AND id IN (SELECT task_id FROM plan_entries)"
    )
    # One statement at a time, all inside the caller's transaction, so a failure
    # part-way leaves the old table exactly as it was.
    db.execute("ALTER TABLE plan_entries RENAME TO plan_entries_old")
    db.execute("DROP INDEX IF EXISTS plan_entries_day")
    db.execute(PLAN_ENTRIES_TABLE)
    db.execute(PLAN_ENTRIES_INDEX)
    db.execute(
        "INSERT INTO plan_entries (id, day, scope, group_id, item_id, task_id, measure, amount, "
        "position, start_min, end_min) "
        "SELECT id, day, CASE WHEN task_id IS NULL THEN 'item' ELSE 'task' END, NULL, "
        "CASE WHEN task_id IS NULL THEN item_id END, task_id, 'pomodoros', pomodoros, "
        "position, start_min, end_min FROM plan_entries_old"
    )
    db.execute("DROP TABLE plan_entries_old")
