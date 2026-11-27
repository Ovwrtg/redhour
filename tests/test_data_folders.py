"""Each request uses the data folder it belongs to.

The personal instance has one data folder. The demo will have one per visitor, all
served by the same program at the same time, so nothing may be shared between them.
"""


def test_two_data_folders_at_once(make_api, tmp_path):
    first = make_api(tmp_path / "first")
    second = make_api(tmp_path / "second")

    first.post("/api/groups", {"name": "Only in the first"})
    second.put("/api/settings", {"timeFormat": "12h"})

    assert "Only in the first" in [g["name"] for g in first.bootstrap()["groups"]]
    assert "Only in the first" not in [g["name"] for g in second.bootstrap()["groups"]]
    assert first.bootstrap()["settings"]["timeFormat"] == "24h"
    assert second.bootstrap()["settings"]["timeFormat"] == "12h"


def test_uploads_stay_in_their_folder(make_api, tmp_path):
    first = make_api(tmp_path / "first")
    second = make_api(tmp_path / "second")

    png = b"\x89PNG\r\n\x1a\n" + b"rest of the picture"
    name = first.send("POST", "/api/backgrounds", png, content_type="image/png").json()["file"]

    assert (tmp_path / "first" / "backgrounds" / name).exists()
    assert not (tmp_path / "second" / "backgrounds" / name).exists()
    assert name not in second.bootstrap()["backgrounds"]
    assert second.send("GET", f"/backgrounds/{name}").status == 404
