"""Where things live on disk."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATIC_DIR = ROOT / "static"
# Photos that come with the app. Uploads go to the data folder instead.
BUILTIN_BACKGROUNDS_DIR = STATIC_DIR / "backgrounds"


class Config:
    """Set once by db.initialize, when the server starts."""
    db_path = None
    backgrounds_dir = None
