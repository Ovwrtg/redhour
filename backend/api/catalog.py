"""What you can time: groups, the items inside them, and timer presets."""
from ..checks import clean_color, clean_name, int_in, require

# (focus, break) minutes: what a new data folder starts with, and what
# "Restore default presets" brings back.
DEFAULT_PRESETS = [(25, 5), (45, 5), (50, 10)]


# ---- groups ----------------------------------------------------------------

def create_group(db, body, _query):
    cursor = db.execute(
        "INSERT INTO item_groups (name, color) VALUES (?, ?)",
        (clean_name(body.get("name")), clean_color(body.get("color", 1))),
    )
    return {"id": cursor.lastrowid}


def update_group(db, body, _query, group_id):
    group = require(db, "item_groups", group_id)
    name = clean_name(body["name"]) if "name" in body else group["name"]
    color = clean_color(body["color"]) if "color" in body else group["color"]
    db.execute("UPDATE item_groups SET name = ?, color = ? WHERE id = ?", (name, color, group_id))
    return {"ok": True}


def delete_group(db, _body, _query, group_id):
    # Groups and items are hidden, never erased, so past stats keep their names.
    require(db, "item_groups", group_id)
    db.execute(
        "DELETE FROM goals WHERE (scope = 'group' AND scope_id = ?) OR (scope = 'item' AND scope_id IN "
        "(SELECT id FROM items WHERE group_id = ?))",
        (group_id, group_id),
    )
    db.execute(
        "UPDATE tasks SET item_id = NULL WHERE item_id IN (SELECT id FROM items WHERE group_id = ?)",
        (group_id,),
    )
    db.execute("UPDATE items SET archived = 1 WHERE group_id = ?", (group_id,))
    db.execute("UPDATE item_groups SET archived = 1 WHERE id = ?", (group_id,))
    return {"ok": True}


# ---- items -----------------------------------------------------------------

def create_item(db, body, _query):
    group_id = int_in(body.get("group_id"), 1, 2**53, "group_id")
    require(db, "item_groups", group_id)
    cursor = db.execute(
        "INSERT INTO items (group_id, name) VALUES (?, ?)",
        (group_id, clean_name(body.get("name"))),
    )
    return {"id": cursor.lastrowid}


def update_item(db, body, _query, item_id):
    require(db, "items", item_id)
    db.execute("UPDATE items SET name = ? WHERE id = ?", (clean_name(body.get("name")), item_id))
    return {"ok": True}


def delete_item(db, _body, _query, item_id):
    require(db, "items", item_id)
    db.execute("DELETE FROM goals WHERE scope = 'item' AND scope_id = ?", (item_id,))
    db.execute("UPDATE tasks SET item_id = NULL WHERE item_id = ?", (item_id,))
    db.execute("UPDATE items SET archived = 1 WHERE id = ?", (item_id,))
    return {"ok": True}


# ---- presets ---------------------------------------------------------------

def clean_preset(body):
    return (
        int_in(body.get("focus_min"), 1, 600, "Focus minutes"),
        int_in(body.get("break_min"), 1, 240, "Break minutes"),
        int_in(body.get("long_break_min", 0), 0, 240, "Long break minutes"),
    )


def create_preset(db, body, _query):
    cursor = db.execute(
        "INSERT INTO presets (focus_min, break_min, long_break_min) VALUES (?, ?, ?)",
        clean_preset(body),
    )
    return {"id": cursor.lastrowid}


def update_preset(db, body, _query, preset_id):
    require(db, "presets", preset_id)
    db.execute(
        "UPDATE presets SET focus_min = ?, break_min = ?, long_break_min = ? WHERE id = ?",
        (*clean_preset(body), preset_id),
    )
    return {"ok": True}


def delete_preset(db, _body, _query, preset_id):
    require(db, "presets", preset_id)
    db.execute("DELETE FROM presets WHERE id = ?", (preset_id,))
    return {"ok": True}


def add_default_presets(db):
    db.executemany("INSERT INTO presets (focus_min, break_min) VALUES (?, ?)", DEFAULT_PRESETS)


def reset_presets(db, _body, _query):
    """Replaces all timer presets with the default ones."""
    db.execute("DELETE FROM presets")
    add_default_presets(db)
    return {"ok": True}


ROUTES = [
    ("POST", r"/api/groups", create_group),
    ("PATCH", r"/api/groups/(\d+)", update_group),
    ("DELETE", r"/api/groups/(\d+)", delete_group),
    ("POST", r"/api/items", create_item),
    ("PATCH", r"/api/items/(\d+)", update_item),
    ("DELETE", r"/api/items/(\d+)", delete_item),
    ("POST", r"/api/presets", create_preset),
    ("POST", r"/api/presets/reset", reset_presets),
    ("PATCH", r"/api/presets/(\d+)", update_preset),
    ("DELETE", r"/api/presets/(\d+)", delete_preset),
]
