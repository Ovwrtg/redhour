"""App settings, and the background pictures: built-in photos and your own uploads."""
import functools
import json
import re
import uuid
from datetime import timedelta

from ..checks import ApiError, int_in
from ..config import BUILTIN_BACKGROUNDS_DIR

DEFAULT_SETTINGS = {
    "autoStartBreak": False,
    "autoStartFocus": False,
    "maxAutoRounds": 4,
    "maxOvertimeMin": 60,
    "maxStopwatchHours": 4,
    "longBreakEvery": 4,
    "sound": True,
    "notifications": False,
    "background": "scene:midnight",
    "backgroundOrder": [],
    "dim": 30,
    "panelDark": 62,
    "dayPanelOpen": False,
    "tabIcon": "line",
    # Show the running timer in the browser tab's title.
    "tabTimer": True,
    "lastItemId": None,
    "lastPresetId": None,
    # The planner remembers how you last measured each group, item or task.
    "planMeasures": {},
    # The item each timer preset was last used with: picking the item picks the preset.
    "itemPresets": {},
    # When a day starts. Work before this hour counts for the day before.
    "dayStartHour": 2,
    # How times of day are written: "24h" (13:30) or "12h" (1:30 PM).
    "timeFormat": "24h",
    # The pages' colours: "dark" (the default), "light", or "auto" to follow the computer.
    "theme": "dark",
    # Minutes the stopwatch last reminded you after, per item id (0 means off).
    "stopwatchReminders": {},
}
# Things the app remembers for you rather than choices you make in Settings.
# "Restore default settings" leaves them alone.
REMEMBERED = {
    "backgroundOrder", "dayPanelOpen", "lastItemId", "lastPresetId",
    "planMeasures", "itemPresets", "stopwatchReminders",
}
SETTING_RANGES = {
    "maxAutoRounds": (1, 20),
    "maxOvertimeMin": (0, 480),
    "maxStopwatchHours": (0, 24),
    "longBreakEvery": (2, 12),
    "dim": (0, 90),
    "panelDark": (0, 95),
    "dayStartHour": (0, 6),
}
BACKGROUND_RE = re.compile(r"^(scene:[a-z]+|image:[0-9a-f]{32}\.(jpg|png|webp|gif))$")
BACKGROUND_FILE_RE = re.compile(r"^[0-9a-f]{32}\.(jpg|png|webp|gif)$")


# ---- settings --------------------------------------------------------------

def read_settings(db):
    stored = {
        row["key"]: json.loads(row["value"])
        for row in db.execute("SELECT key, value FROM settings")
    }
    return {key: stored.get(key, default) for key, default in DEFAULT_SETTINGS.items()}


def write_setting(db, key, value):
    db.execute(
        "INSERT INTO settings (key, value) VALUES (?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, json.dumps(value)),
    )


def clean_setting(key, value):
    if key not in DEFAULT_SETTINGS:
        raise ApiError(400, f"Unknown setting: {key}")
    if isinstance(DEFAULT_SETTINGS[key], bool):
        if not isinstance(value, bool):
            raise ApiError(400, f"{key} must be true or false")
    elif key in SETTING_RANGES:
        low, high = SETTING_RANGES[key]
        int_in(value, low, high, key)
    elif key == "background":
        if not isinstance(value, str) or not BACKGROUND_RE.match(value):
            raise ApiError(400, "Invalid background")
    elif key == "timeFormat":
        if value not in ("24h", "12h"):
            raise ApiError(400, "timeFormat must be 24h or 12h")
    elif key == "theme":
        if value not in ("auto", "light", "dark"):
            raise ApiError(400, "theme must be auto, light or dark")
    elif key == "tabIcon":
        if not isinstance(value, str) or not re.fullmatch(r"[a-z]{1,20}", value):
            raise ApiError(400, "Invalid tab icon")
    elif key == "backgroundOrder":
        names_ok = isinstance(value, list) and len(value) <= 5000 and all(
            isinstance(name, str) and BACKGROUND_FILE_RE.match(name) for name in value
        )
        if not names_ok:
            raise ApiError(400, "Invalid background order")
    elif key == "planMeasures":
        valid = isinstance(value, dict) and len(value) <= 2000 and all(
            isinstance(name, str) and re.fullmatch(r"(group|item|task):\d{1,15}", name)
            and measure in ("pomodoros", "minutes", "tick")
            for name, measure in value.items()
        )
        if not valid:
            raise ApiError(400, "Invalid plan measures")
    elif key == "itemPresets":
        valid = isinstance(value, dict) and len(value) <= 2000 and all(
            isinstance(name, str) and re.fullmatch(r"\d{1,15}", name)
            and isinstance(preset, int) and not isinstance(preset, bool) and preset >= 1
            for name, preset in value.items()
        )
        if not valid:
            raise ApiError(400, "Invalid item presets")
    elif key == "stopwatchReminders":
        valid = isinstance(value, dict) and len(value) <= 2000 and all(
            isinstance(name, str) and re.fullmatch(r"\d{1,15}", name)
            and isinstance(minutes, int) and not isinstance(minutes, bool) and 0 <= minutes <= 24 * 60
            for name, minutes in value.items()
        )
        if not valid:
            raise ApiError(400, "Invalid stopwatch reminders")
    elif value is not None:
        int_in(value, 1, 2**53, key)
    return value


def study_today(db):
    """Today's date as YYYY-MM-DD where this person is, with the day starting at the
    dayStartHour setting."""
    hour = read_settings(db)["dayStartHour"]
    return (db.folder.now() - timedelta(hours=hour)).date().isoformat()


def update_settings(db, body, _query):
    for key, value in body.items():
        write_setting(db, key, clean_setting(key, value))
    return read_settings(db)


def reset_settings(db, _body, _query):
    """Puts every setting back to its default, except what the app remembers for you.
    Hidden built-in backgrounds stay hidden: that's not in DEFAULT_SETTINGS either."""
    reset = sorted(set(DEFAULT_SETTINGS) - REMEMBERED)
    db.execute(f"DELETE FROM settings WHERE key IN ({', '.join('?' * len(reset))})", reset)
    return read_settings(db)


# ---- backgrounds -----------------------------------------------------------

@functools.cache
def builtin_credits():
    """Who took each built-in photo, its title and licence, by file name. Read once, from
    static/backgrounds/credits.json, the one list of where the photos come from."""
    return json.loads((BUILTIN_BACKGROUNDS_DIR / "credits.json").read_text(encoding="utf-8"))


def settings_for_page(db, backgrounds):
    """The settings as the page gets them. A chosen photo that's no longer there (a
    built-in one later taken out of the app) gives way to the default background."""
    values = read_settings(db)
    chosen = values["background"]
    if chosen.startswith("image:") and chosen.removeprefix("image:") not in backgrounds:
        values["background"] = DEFAULT_SETTINGS["background"]
    return values


def image_files(folder):
    return {path.name for path in folder.iterdir() if BACKGROUND_FILE_RE.match(path.name)}


def hidden_builtins(db):
    """Built-in photos you removed. They're part of the app's code, so they're hidden
    rather than deleted. Kept out of DEFAULT_SETTINGS because only the server sets it."""
    row = db.execute("SELECT value FROM settings WHERE key = 'hiddenBackgrounds'").fetchone()
    return set(json.loads(row["value"])) if row else set()


def background_path(folder, filename):
    """Where a picture lives: this data folder's uploads first, then the built-in photos.
    Without a data folder (a demo visitor with no sandbox yet), only the built-in ones."""
    upload = folder.backgrounds_dir / filename if folder else None
    return upload if upload and upload.exists() else BUILTIN_BACKGROUNDS_DIR / filename


def ordered_backgrounds(db):
    """Image files in the order the user chose, then any the order doesn't mention."""
    files = image_files(db.folder.backgrounds_dir) | (image_files(BUILTIN_BACKGROUNDS_DIR) - hidden_builtins(db))
    chosen = [name for name in dict.fromkeys(read_settings(db)["backgroundOrder"]) if name in files]
    return chosen + sorted(files - set(chosen))


def image_extension(data):
    """Tells the image type from the file's first bytes, whatever its name claims."""
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    raise ApiError(415, "Please upload a JPEG, PNG, WebP or GIF image")


def add_background(db, data):
    filename = f"{uuid.uuid4().hex}.{image_extension(data)}"
    order = ordered_backgrounds(db)
    (db.folder.backgrounds_dir / filename).write_bytes(data)
    # New images go first so they don't get lost at the bottom.
    write_setting(db, "backgroundOrder", [filename, *order])
    return {"file": filename}


def delete_background(db, _body, _query, filename):
    if not BACKGROUND_FILE_RE.match(filename) or filename not in ordered_backgrounds(db):
        raise ApiError(404, "Not found")
    upload = db.folder.backgrounds_dir / filename
    if upload.exists():
        upload.unlink()
    else:
        write_setting(db, "hiddenBackgrounds", sorted(hidden_builtins(db) | {filename}))
    if read_settings(db)["background"] == f"image:{filename}":
        write_setting(db, "background", DEFAULT_SETTINGS["background"])
    return {"ok": True}


# Uploads arrive as raw image bytes rather than JSON, so web.py handles
# POST /api/backgrounds itself and calls add_background.
ROUTES = [
    ("PUT", r"/api/settings", update_settings),
    ("POST", r"/api/settings/reset", reset_settings),
    ("DELETE", r"/api/backgrounds/([0-9a-z.]+)", delete_background),
]
