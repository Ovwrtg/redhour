"""Demo sandboxes: a private copy of the demo data for each visitor.

Only used when the server runs with --demo. A visitor's browser holds a cookie with
a random id, and their sandbox is the folder sandboxes/<id>/: an ordinary DataFolder
(a database and a backgrounds folder) plus sandbox.json, which records when it was
made and the visitor's time zone.

    made      when the page first asks for its data (GET /api/bootstrap) without a
              valid cookie. Loading the page alone doesn't, so crawlers that don't run
              the page's JavaScript never make one.
    used      every request touches sandbox.json, so its "modified" time is the last use.
    expires   4 days after it was made. The hourly cleanup deletes it; a returning
              visitor simply gets a fresh one.

Limits against abuse (see DESIGN.md, "The public demo"):
    MAX_SANDBOXES at once. When full, the one unused for longest is deleted, so a new
                  visitor is never turned away.
    NEW_PER_HOUR  new sandboxes per IP address per hour. Generous on purpose: a whole
                  office, university or provider (CG-NAT) can share one address.
    MAX_BYTES     of database per sandbox. Beyond that, saving is refused.
"""
import ipaddress
import json
import os
import re
import secrets
import shutil
import threading
import time
from collections import defaultdict, deque
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .checks import ApiError
from .config import DataFolder
from .startup import initialize

COOKIE = "redhour_sandbox"
LIFETIME = 4 * 24 * 3600            # seconds
MAX_SANDBOXES = 5000
NEW_PER_HOUR = 20
MAX_BYTES = 5 * 1024 * 1024
CLEANUP_EVERY = 3600                # seconds
META = "sandbox.json"
# 32 hex characters: 128 random bits, so ids can't be guessed. Checking the shape also
# stops a made-up cookie like "../../etc" from ever becoming a path.
ID_RE = re.compile(r"^[0-9a-f]{32}$")


def visitor_key(ip):
    """Who counts as one visitor for the hourly limit.

    An IPv4 address is often shared by many people, so it counts as one. With IPv6, a
    single home gets a whole block of addresses (a /64) and could hop between them,
    so the block counts as one.
    """
    try:
        address = ipaddress.ip_address(ip)
    except ValueError:
        return ip
    if address.version == 6:
        return str(ipaddress.ip_network(f"{address}/64", strict=False))
    return str(address)


def clean_time_zone(name):
    """The time zone the browser sent, like "America/New_York", or UTC if it's unusable."""
    if isinstance(name, str) and re.fullmatch(r"[A-Za-z][A-Za-z0-9_+\-]*(/[A-Za-z0-9_+\-]+)*", name) \
            and len(name) <= 64:
        try:
            ZoneInfo(name)
            return name
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return "UTC"


class Sandboxes:
    """All the demo's sandboxes, in one folder. Shared by every request."""

    def __init__(self, root, max_sandboxes=MAX_SANDBOXES, new_per_hour=NEW_PER_HOUR,
                 max_bytes=MAX_BYTES, lifetime=LIFETIME):
        self.root = root
        self.max_sandboxes = max_sandboxes
        self.new_per_hour = new_per_hour
        self.max_bytes = max_bytes
        self.lifetime = lifetime
        # Requests run in parallel threads; making and deleting sandboxes happens one
        # at a time, so two requests can't both take the last free place.
        self.lock = threading.Lock()
        # Visitor key -> when they made their recent sandboxes. Kept in memory only:
        # nothing about visitors is ever written to disk.
        self.recent = defaultdict(deque)
        root.mkdir(parents=True, exist_ok=True)

    def folder(self, sandbox_id, meta):
        return DataFolder(self.root / sandbox_id, meta["timeZone"], meta["created"] + self.lifetime)

    def open(self, sandbox_id):
        """The visitor's DataFolder, or None if the id is malformed, unknown or expired."""
        if not isinstance(sandbox_id, str) or not ID_RE.match(sandbox_id):
            return None
        meta_path = self.root / sandbox_id / META
        try:
            meta = json.loads(meta_path.read_text())
            if time.time() > meta["created"] + self.lifetime:
                return None
            os.utime(meta_path)             # "last used: now"
        except (OSError, ValueError, KeyError, TypeError):
            return None
        return self.folder(sandbox_id, meta)

    def create(self, ip, time_zone):
        """A new sandbox full of demo data. Returns (id, DataFolder)."""
        now = time.time()
        with self.lock:
            recent = self.recent[visitor_key(ip)]
            while recent and now - recent[0] > 3600:
                recent.popleft()
            if len(recent) >= self.new_per_hour:
                raise ApiError(429, "Too many demos were started from your network in the last hour. "
                                    "Please try again later.")
            recent.append(now)
            self.make_room()
            sandbox_id = secrets.token_hex(16)
            meta = {"created": now, "timeZone": clean_time_zone(time_zone)}
            folder = self.folder(sandbox_id, meta)
            initialize(folder, demo=True)
            # Written last: a sandbox that failed half-way has no sandbox.json, so it's
            # never opened, and the cleanup removes it.
            (folder.path / META).write_text(json.dumps(meta))
        return sandbox_id, folder

    def delete(self, sandbox_id):
        """Deletes one sandbox now (the demo's Start over)."""
        if isinstance(sandbox_id, str) and ID_RE.match(sandbox_id):
            with self.lock:
                shutil.rmtree(self.root / sandbox_id, ignore_errors=True)

    def too_big(self, folder):
        try:
            return folder.db_path.stat().st_size > self.max_bytes
        except OSError:
            return False

    # ---- tidying up (call these with the lock held) ----------------------------

    def last_used(self, path):
        try:
            return (path / META).stat().st_mtime
        except OSError:
            return 0

    def make_room(self):
        """If the demo is full, deletes the sandboxes unused for longest."""
        existing = [path for path in self.root.iterdir() if path.is_dir()]
        extra = len(existing) - self.max_sandboxes + 1
        if extra > 0:
            for path in sorted(existing, key=self.last_used)[:extra]:
                shutil.rmtree(path, ignore_errors=True)

    def cleanup(self):
        """Deletes expired and broken sandboxes, and forgets old hourly counts."""
        now = time.time()
        with self.lock:
            for path in self.root.iterdir():
                if not path.is_dir():
                    continue
                try:
                    expired = now > json.loads((path / META).read_text())["created"] + self.lifetime
                except (OSError, ValueError, KeyError, TypeError):
                    expired = True          # no readable sandbox.json: half-made or damaged
                if expired:
                    shutil.rmtree(path, ignore_errors=True)
            for key in [key for key, times in self.recent.items() if not times or now - times[-1] > 3600]:
                del self.recent[key]

    def start_cleanup(self):
        """Runs the cleanup now, then every hour, in the background."""
        def loop():
            while True:
                self.cleanup()
                time.sleep(CLEANUP_EVERY)
        threading.Thread(target=loop, daemon=True).start()
