"""Getting the data folder ready when the server starts."""

from .api.catalog import add_default_presets
from .api.plans import take_from_goals
from .api.settings import study_today, write_setting
from .db import connect, create_tables
from .demo_data import add_demo_data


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
                    add_demo_data(db)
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
    add_default_presets(db)
