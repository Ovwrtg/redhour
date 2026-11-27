"""Groups, the items inside them, and timer presets."""

# What a fresh data folder starts with (see add_defaults in backend/startup.py).
STUDIES, PERSONAL = 1, 2
GENERAL_STUDY, CLEANING = 1, 2


def find(rows, row_id):
    return next(row for row in rows if row["id"] == row_id)


# ---- groups -------------------------------------------------------------------

def test_create_group(api):
    new = api.post("/api/groups", {"name": "  Music  ", "color": 3})["id"]
    group = find(api.bootstrap()["groups"], new)
    assert group["name"] == "Music"          # spaces trimmed
    assert group["color"] == 3
    assert group["archived"] == 0


def test_group_needs_a_sensible_name_and_color(api):
    api.post("/api/groups", {"name": "   "}, status=400)
    api.post("/api/groups", {"name": "x" * 81}, status=400)
    api.post("/api/groups", {"name": 5}, status=400)
    api.post("/api/groups", {"name": "Music", "color": 9}, status=400)
    api.post("/api/groups", {"name": "Music", "color": True}, status=400)


def test_rename_group(api):
    api.patch(f"/api/groups/{STUDIES}", {"name": "University"})
    group = find(api.bootstrap()["groups"], STUDIES)
    assert group["name"] == "University"
    assert group["color"] == 1               # left out, so unchanged


def test_missing_group(api):
    api.patch("/api/groups/999", {"name": "x"}, status=404)
    api.delete("/api/groups/999", status=404)


def test_deleting_a_group_hides_it_and_its_items(api):
    api.post("/api/goals", {"scope": "group", "scope_id": STUDIES, "target": 4})
    api.post("/api/goals", {"scope": "item", "scope_id": GENERAL_STUDY, "target": 2})
    api.post("/api/goals", {"scope": "item", "scope_id": CLEANING, "target": 1})
    task = api.post("/api/tasks", {"title": "Read chapter 3", "item_id": GENERAL_STUDY})["id"]

    api.delete(f"/api/groups/{STUDIES}")

    data = api.bootstrap()
    # Hidden, not erased, so past stats keep their names.
    assert find(data["groups"], STUDIES)["archived"] == 1
    assert find(data["items"], GENERAL_STUDY)["archived"] == 1
    # Its goals and its items' goals go; other goals stay.
    assert [goal["scope_id"] for goal in data["goals"]] == [CLEANING]
    # Its tasks stay, but no longer count under it.
    assert find(data["tasks"], task)["item_id"] is None


# ---- items --------------------------------------------------------------------

def test_create_and_rename_item(api):
    new = api.post("/api/items", {"group_id": PERSONAL, "name": "Guitar"})["id"]
    api.patch(f"/api/items/{new}", {"name": "Piano"})
    item = find(api.bootstrap()["items"], new)
    assert item["name"] == "Piano"
    assert item["group_id"] == PERSONAL


def test_item_needs_a_real_group(api):
    api.post("/api/items", {"group_id": 999, "name": "Guitar"}, status=404)
    api.post("/api/items", {"name": "Guitar"}, status=400)


def test_deleting_an_item(api):
    api.post("/api/goals", {"scope": "item", "scope_id": CLEANING, "target": 1})
    task = api.post("/api/tasks", {"title": "Windows", "item_id": CLEANING})["id"]
    api.post("/api/sessions", {
        "client_id": "a", "item_id": CLEANING, "started_at": 0, "ended_at": 1_500_000,
        "planned_seconds": 1500, "focus_seconds": 1500,
    })

    api.delete(f"/api/items/{CLEANING}")

    data = api.bootstrap()
    assert find(data["items"], CLEANING)["archived"] == 1
    assert data["goals"] == []
    assert find(data["tasks"], task)["item_id"] is None
    # Recorded work is never deleted with it.
    assert len(api.get("/api/sessions")) == 1


# ---- presets ------------------------------------------------------------------

def test_presets(api):
    new = api.post("/api/presets", {"focus_min": 30, "break_min": 5})["id"]
    preset = find(api.bootstrap()["presets"], new)
    assert (preset["focus_min"], preset["break_min"], preset["long_break_min"]) == (30, 5, 0)

    api.patch(f"/api/presets/{new}", {"focus_min": 40, "break_min": 10, "long_break_min": 20})
    preset = find(api.bootstrap()["presets"], new)
    assert (preset["focus_min"], preset["break_min"], preset["long_break_min"]) == (40, 10, 20)

    api.delete(f"/api/presets/{new}")
    assert new not in [p["id"] for p in api.bootstrap()["presets"]]


def test_preset_limits(api):
    api.post("/api/presets", {"focus_min": 0, "break_min": 5}, status=400)
    api.post("/api/presets", {"focus_min": 601, "break_min": 5}, status=400)
    api.post("/api/presets", {"focus_min": 25, "break_min": 0}, status=400)
    api.post("/api/presets", {"focus_min": 25, "break_min": 5, "long_break_min": 241}, status=400)
    api.post("/api/presets", {"focus_min": "25", "break_min": 5}, status=400)


def test_restore_default_presets(api):
    for preset in api.bootstrap()["presets"]:
        api.delete(f"/api/presets/{preset['id']}")
    api.post("/api/presets", {"focus_min": 90, "break_min": 20})

    api.post("/api/presets/reset", {})

    presets = api.bootstrap()["presets"]
    assert [(p["focus_min"], p["break_min"], p["long_break_min"]) for p in presets] == \
        [(25, 5, 0), (45, 5, 0), (50, 10, 0)]
