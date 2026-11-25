"""Tasks: the inbox and the four boxes of the Eisenhower matrix."""
import time

from ..checks import ApiError, clean_day, int_in, require
from ..db import rows

# Quadrant 0 is the inbox: tasks that haven't been sorted into a box yet.
INBOX = 0
# What the Focus button starts for a task: whatever was used last time.
FOCUS_MODES = ("pomodoro", "stopwatch")


def clean_task_title(value):
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= 200:
        raise ApiError(400, "Task name must be 1 to 200 characters")
    return value.strip()


def clean_task_item(db, value):
    if value is None:
        return None
    require(db, "items", int_in(value, 1, 2**53, "item_id"))
    return value


def clean_task_extras(body, task=None):
    """The optional due date and estimate (in Pomodoros); None clears them."""
    due_day = task["due_day"] if task else None
    if "due_day" in body:
        due_day = None if body["due_day"] is None else clean_day(body["due_day"], "Due date")
    estimate = task["estimate"] if task else None
    if "estimate" in body:
        estimate = None if body["estimate"] is None else int_in(body["estimate"], 1, 100, "Estimate")
    return due_day, estimate


def get_tasks(db, _body, _query):
    return rows(db.execute(
        "SELECT tasks.*, COALESCE(SUM(sessions.focus_seconds), 0) AS focus_seconds, "
        "COALESCE(SUM(sessions.completed), 0) AS pomodoros FROM tasks "
        "LEFT JOIN sessions ON sessions.task_id = tasks.id "
        "GROUP BY tasks.id ORDER BY tasks.quadrant, tasks.position, tasks.id"
    ))


def create_task(db, body, _query):
    quadrant = int_in(body.get("quadrant", INBOX), INBOX, 4, "quadrant")
    last = db.execute("SELECT MAX(position) FROM tasks WHERE quadrant = ?", (quadrant,)).fetchone()[0]
    cursor = db.execute(
        "INSERT INTO tasks (title, quadrant, position, item_id, due_day, estimate) VALUES (?, ?, ?, ?, ?, ?)",
        (clean_task_title(body.get("title")), quadrant, (last or 0) + 1,
         clean_task_item(db, body.get("item_id")), *clean_task_extras(body)),
    )
    return {"id": cursor.lastrowid}


def place_task(db, task_id, quadrant, before_id):
    """Puts a task in a quadrant, just before another task or else at the end."""
    others = [
        row["id"] for row in db.execute(
            "SELECT id FROM tasks WHERE quadrant = ? AND id != ? ORDER BY position, id",
            (quadrant, task_id),
        )
    ]
    index = others.index(before_id) if before_id in others else len(others)
    others.insert(index, task_id)
    db.executemany(
        "UPDATE tasks SET quadrant = ?, position = ? WHERE id = ?",
        [(quadrant, position, row_id) for position, row_id in enumerate(others)],
    )


def update_task(db, body, _query, task_id):
    task = require(db, "tasks", task_id)
    title = clean_task_title(body["title"]) if "title" in body else task["title"]
    item_id = clean_task_item(db, body["item_id"]) if "item_id" in body else task["item_id"]
    done = task["done"]
    done_at = task["done_at"]
    if "done" in body:
        if not isinstance(body["done"], bool):
            raise ApiError(400, "done must be true or false")
        done = int(body["done"])
        done_at = int(time.time() * 1000) if done else None
    focus_mode = body.get("focus_mode", task["focus_mode"])
    if focus_mode not in FOCUS_MODES:
        raise ApiError(400, "focus_mode must be pomodoro or stopwatch")
    db.execute(
        "UPDATE tasks SET title = ?, item_id = ?, done = ?, done_at = ?, focus_mode = ?, due_day = ?, "
        "estimate = ? WHERE id = ?",
        (title, item_id, done, done_at, focus_mode, *clean_task_extras(body, task), task_id),
    )
    if "quadrant" in body:
        place_task(db, task_id, int_in(body["quadrant"], INBOX, 4, "quadrant"), body.get("before_id"))
    return {"ok": True}


def delete_task(db, _body, _query, task_id):
    require(db, "tasks", task_id)
    db.execute("UPDATE sessions SET task_id = NULL WHERE task_id = ?", (task_id,))
    # A plan for a task means nothing once the task is gone.
    db.execute("DELETE FROM plan_entries WHERE task_id = ?", (task_id,))
    db.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
    return {"ok": True}


ROUTES = [
    ("GET", r"/api/tasks", get_tasks),
    ("POST", r"/api/tasks", create_task),
    ("PATCH", r"/api/tasks/(\d+)", update_task),
    ("DELETE", r"/api/tasks/(\d+)", delete_task),
]
