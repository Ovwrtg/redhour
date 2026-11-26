#!/usr/bin/env python3
"""Nightly backup of a Redhour data folder.

    python3 tools/backup.py DATA_DIR BACKUP_DIR [--keep 30]

- Copies the database to BACKUP_DIR/db/pomodoro-YYYY-MM-DD.db using SQLite's own backup
  function, which is safe while the app is running, then checks the copy is intact.
- Copies new uploaded backgrounds to BACKUP_DIR/backgrounds. Files there are never deleted,
  so a picture removed by mistake can still be found.
- Keeps the newest --keep database copies and deletes older ones.

BACKUP_DIR must already exist. That's deliberate: if the backup disk isn't mounted, its
folder is missing and the backup fails loudly instead of quietly filling the main disk.
Uses only the standard library. Exits with an error code if anything goes wrong.
"""
import argparse
import shutil
import sqlite3
import sys
from datetime import date
from pathlib import Path

DB_NAME = "pomodoro.db"


def backup_database(data_dir, db_dir):
    db_dir.mkdir(exist_ok=True)
    target = db_dir / f"pomodoro-{date.today().isoformat()}.db"
    partial = target.with_suffix(".partial")
    partial.unlink(missing_ok=True)

    source = sqlite3.connect(data_dir / DB_NAME)
    copy = sqlite3.connect(partial)
    try:
        source.backup(copy)
        result = copy.execute("PRAGMA integrity_check").fetchone()[0]
    finally:
        copy.close()
        source.close()
    if result != "ok":
        partial.unlink()
        raise RuntimeError(f"the copy failed its integrity check: {result}")
    # Renaming only at the end means a half-written copy never looks like a real backup.
    partial.replace(target)
    return target


def backup_backgrounds(data_dir, backgrounds_dir):
    source = data_dir / "backgrounds"
    if not source.is_dir():
        return 0
    backgrounds_dir.mkdir(exist_ok=True)
    copied = 0
    for picture in source.iterdir():
        # Uploads get a random, unique name, so a file that's already there is the same file.
        if picture.is_file() and not (backgrounds_dir / picture.name).exists():
            shutil.copy2(picture, backgrounds_dir / picture.name)
            copied += 1
    return copied


def prune(db_dir, keep):
    copies = sorted(db_dir.glob("pomodoro-*.db"))  # dates in the name sort oldest first
    old = copies[:-keep]
    for path in old:
        path.unlink()
    return len(old)


def main():
    parser = argparse.ArgumentParser(description="Back up a Redhour data folder")
    parser.add_argument("data_dir", type=Path, help="the app's data folder")
    parser.add_argument("backup_dir", type=Path, help="an existing folder to back up into")
    parser.add_argument("--keep", type=int, default=30, help="database copies to keep (default 30)")
    args = parser.parse_args()

    if not (args.data_dir / DB_NAME).is_file():
        sys.exit(f"No {DB_NAME} in {args.data_dir}")
    if not args.backup_dir.is_dir():
        sys.exit(f"{args.backup_dir} doesn't exist. Is the backup disk mounted?")
    if args.keep < 1:
        sys.exit("--keep must be at least 1")

    try:
        target = backup_database(args.data_dir, args.backup_dir / "db")
        pictures = backup_backgrounds(args.data_dir, args.backup_dir / "backgrounds")
        removed = prune(args.backup_dir / "db", args.keep)
    except (OSError, sqlite3.Error, RuntimeError) as error:
        sys.exit(f"Backup failed: {error}")
    print(f"Saved {target} ({target.stat().st_size // 1024} KB), "
          f"{pictures} new background(s), {removed} old copy/copies removed")


if __name__ == "__main__":
    main()
