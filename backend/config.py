"""Where things live on disk."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATIC_DIR = ROOT / "static"
# Photos that come with the app. Uploads go to the data folder instead.
BUILTIN_BACKGROUNDS_DIR = STATIC_DIR / "backgrounds"


class DataFolder:
    """One person's data: the database file and the pictures they uploaded.

    The personal instance has one. The demo has one per visitor, so nothing may assume
    there's only one: each request is given the folder it belongs to (see web.py).
    """

    def __init__(self, path):
        self.path = Path(path)
        self.db_path = self.path / "pomodoro.db"
        self.backgrounds_dir = self.path / "backgrounds"
