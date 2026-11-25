"""Recorded focus sessions: Pomodoros and stopwatch runs."""
import json

from ..checks import ApiError, clean_note, int_in, require
from ..db import rows


def clean_pauses(value, started, ended):
    """Keeps the sensible [from, to] pairs inside the session, oldest first.

    Bad pairs are dropped rather than refused: losing a whole session over
    its pause list would be far worse than losing the pause list.
    """
    if not isinstance(value, list):
        return []
    pauses = []
    for pair in value[:500]:
        if not (isinstance(pair, list) and len(pair) == 2
                and all(isinstance(n, int) and not isinstance(n, bool) for n in pair)):
            continue
        low, high = max(pair[0], started), min(pair[1], ended)
        if low < high and (not pauses or low >= pauses[-1][1]):
            pauses.append([low, high])
    return pauses


def session_rows(cursor):
    found = rows(cursor)
    for session in found:
        session["pauses"] = json.loads(session["pauses"])
    return found


def refit_end(started, focus_seconds, pauses):
    """Where a session with these pauses ends once it holds focus_seconds of work.

    Pauses that would now come after the end are dropped.
    """
    left = focus_seconds * 1000
    cursor = started
    kept = []
    for low, high in pauses:
        if left <= low - cursor:
            break
        left -= low - cursor
        kept.append([low, high])
        cursor = high
    return cursor + left, kept


def get_sessions(db, _body, query):
    """Sessions started from `since` until just before `until` (both optional, in ms)."""
    try:
        since = int(query.get("since", ["0"])[0])
        until = int(query.get("until", [str(2**53)])[0])
    except ValueError:
        raise ApiError(400, "since and until must be numbers") from None
    return session_rows(db.execute(
        "SELECT * FROM sessions WHERE started_at >= ? AND started_at < ? ORDER BY started_at DESC",
        (since, until),
    ))


def create_session(db, body, _query):
    client_id = body.get("client_id")
    if not isinstance(client_id, str) or not 1 <= len(client_id) <= 64:
        raise ApiError(400, "client_id is required")
    item_id = int_in(body.get("item_id"), 1, 2**53, "item_id")
    require(db, "items", item_id)
    started = int_in(body.get("started_at"), 0, 2**53, "started_at")
    ended = int_in(body.get("ended_at"), started, 2**53, "ended_at")
    planned = int_in(body.get("planned_seconds"), 1, 86400, "planned_seconds")
    focus = int_in(body.get("focus_seconds"), 1, 86400, "focus_seconds")
    mode = body.get("mode", "pomodoro")
    if mode not in ("pomodoro", "stopwatch"):
        raise ApiError(400, "Invalid session mode")
    # A stopwatch has no planned length and never counts as a Pomodoro.
    if mode == "stopwatch":
        planned = focus
    completed = int(mode == "pomodoro" and focus >= planned)
    # A task deleted while its timer was running shouldn't cost you the session.
    task_id = body.get("task_id")
    if task_id is not None:
        int_in(task_id, 1, 2**53, "task_id")
        if db.execute("SELECT 1 FROM tasks WHERE id = ?", (task_id,)).fetchone() is None:
            task_id = None
    # client_id makes retries safe: the same finished session is only stored once.
    db.execute(
        "INSERT OR IGNORE INTO sessions (client_id, item_id, started_at, ended_at, "
        "planned_seconds, focus_seconds, completed, note, task_id, mode, pauses) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (client_id, item_id, started, ended, planned, focus, completed,
         clean_note(body.get("note", "")), task_id, mode,
         json.dumps(clean_pauses(body.get("pauses", []), started, ended))),
    )
    return {"ok": True}


def update_session(db, body, _query, session_id):
    session = require(db, "sessions", session_id)
    focus = session["focus_seconds"]
    ended = session["ended_at"]
    pauses = json.loads(session["pauses"])
    if "focus_seconds" in body:
        new_focus = int_in(body["focus_seconds"], 1, 86400, "focus_seconds")
        if pauses:
            ended, pauses = refit_end(session["started_at"], new_focus, pauses)
        else:
            ended += (new_focus - focus) * 1000
        focus = new_focus
    item_id = session["item_id"]
    if "item_id" in body:
        item_id = int_in(body["item_id"], 1, 2**53, "item_id")
        require(db, "items", item_id)
    note = clean_note(body["note"]) if "note" in body else session["note"]
    stopwatch = session["mode"] == "stopwatch"
    planned = focus if stopwatch else session["planned_seconds"]
    db.execute(
        "UPDATE sessions SET focus_seconds = ?, planned_seconds = ?, ended_at = ?, item_id = ?, "
        "note = ?, completed = ?, pauses = ? WHERE id = ?",
        (focus, planned, ended, item_id, note, int(not stopwatch and focus >= planned),
         json.dumps(pauses), session_id),
    )
    return {"ok": True}


def delete_session(db, _body, _query, session_id):
    require(db, "sessions", session_id)
    db.execute("DELETE FROM sessions WHERE id = ?", (session_id,))
    return {"ok": True}


ROUTES = [
    ("GET", r"/api/sessions", get_sessions),
    ("POST", r"/api/sessions", create_session),
    ("PATCH", r"/api/sessions/(\d+)", update_session),
    ("DELETE", r"/api/sessions/(\d+)", delete_session),
]
