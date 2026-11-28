"""The JSON API the pages talk to, gathered from one file per kind of data.

Each file lists its own ROUTES as (method, URL pattern, function). A part of
the URL in brackets, like (\\d+) for an id, is passed to the function after
the usual three arguments: the database, the JSON body and the query string.
"""
import re

from . import catalog, goals, plans, sessions, settings, tasks
from ..db import rows


def get_bootstrap(db, _body, _query):
    """Everything the app needs when it first opens, in one request."""
    backgrounds = settings.ordered_backgrounds(db)
    return {
        "groups": rows(db.execute("SELECT * FROM item_groups ORDER BY id")),
        "items": rows(db.execute("SELECT * FROM items ORDER BY id")),
        "presets": rows(db.execute("SELECT * FROM presets ORDER BY focus_min, break_min")),
        "goals": rows(db.execute("SELECT * FROM goals ORDER BY id")),
        "tasks": tasks.get_tasks(db, None, None),
        "settings": settings.settings_for_page(db, backgrounds),
        "backgrounds": backgrounds,
        "backgroundCredits": settings.builtin_credits(),
        # Only in the demo: when this visitor's sandbox will be deleted (ms since 1970),
        # for the banner. None for the personal instance, which shows no banner.
        "demo": None if db.folder.expires_at is None else {"expiresAt": int(db.folder.expires_at * 1000)},
    }


ROUTES = [
    ("GET", r"/api/bootstrap", get_bootstrap),
    *sessions.ROUTES,
    *catalog.ROUTES,
    *tasks.ROUTES,
    *plans.ROUTES,
    *goals.ROUTES,
    *settings.ROUTES,
]
ROUTES = [(method, re.compile(pattern + "$"), handler) for method, pattern, handler in ROUTES]
