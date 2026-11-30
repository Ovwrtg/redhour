"""Where things live on disk."""
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
STATIC_DIR = ROOT / "static"
# Photos that come with the app. Uploads go to the data folder instead.
BUILTIN_BACKGROUNDS_DIR = STATIC_DIR / "backgrounds"


class DataFolder:
    """One person's data: the database file and the pictures they uploaded.

    The personal instance has one. The demo has one per visitor, so nothing may assume
    there's only one: each request is given the folder it belongs to (see web.py).
    """

    def __init__(self, path, time_zone=None, expires_at=None):
        self.path = Path(path)
        self.db_path = self.path / "pomodoro.db"
        self.backgrounds_dir = self.path / "backgrounds"
        # The person's time zone, like "America/New_York". None means the server's own,
        # which is right for the personal instance: its server and its user share a time zone.
        self.zone = ZoneInfo(time_zone) if time_zone else None
        # When a demo sandbox will be deleted (seconds since 1970); None if never.
        self.expires_at = expires_at

    def now(self):
        """The current date and time where this person is."""
        return datetime.now(self.zone) if self.zone else datetime.now().astimezone()
