"""Settings, and background pictures (built-in photos and uploads)."""
from backend.config import BUILTIN_BACKGROUNDS_DIR

# The first bytes of a real PNG file; the server tells images apart by these.
PNG = b"\x89PNG\r\n\x1a\n" + b"rest of the picture"


def settings(api):
    return api.bootstrap()["settings"]


def backgrounds(api):
    return api.bootstrap()["backgrounds"]


def upload(api, data=PNG, content_type="image/png"):
    return api.send("POST", "/api/backgrounds", data, content_type=content_type)


def test_defaults(api):
    current = settings(api)
    assert current["dayStartHour"] == 2
    assert current["timeFormat"] == "24h"
    assert current["theme"] == "auto"                  # follow the computer's light or dark
    assert current["sound"] is True


def test_change_settings(api):
    changed = api.put("/api/settings", {"sound": False, "dayStartHour": 4, "timeFormat": "12h"})
    assert (changed["sound"], changed["dayStartHour"], changed["timeFormat"]) == (False, 4, "12h")
    assert settings(api)["dayStartHour"] == 4


def test_bad_settings(api):
    api.put("/api/settings", {"colour": "red"}, status=400)                # unknown
    api.put("/api/settings", {"sound": "yes"}, status=400)
    api.put("/api/settings", {"dayStartHour": 7}, status=400)
    api.put("/api/settings", {"timeFormat": "13h"}, status=400)
    api.put("/api/settings", {"theme": "pink"}, status=400)
    api.put("/api/settings", {"background": "image:../../server.py"}, status=400)
    api.put("/api/settings", {"planMeasures": {"item:1": "hours"}}, status=400)
    # One bad value means none of the request is saved.
    api.put("/api/settings", {"sound": False, "dayStartHour": 7}, status=400)
    assert settings(api)["sound"] is True


def test_upload_a_background(api, data_dir):
    response = upload(api)
    assert response.status == 200
    name = response.json()["file"]
    assert name.endswith(".png")
    assert backgrounds(api)[0] == name                                    # new ones go first
    assert (data_dir / "backgrounds" / name).read_bytes() == PNG

    picture = api.send("GET", f"/backgrounds/{name}")
    assert picture.headers["Content-Type"] == "image/png"
    assert picture.body == PNG


def test_uploads_must_really_be_images(api):
    assert upload(api, b"#!/bin/sh\nrm -rf /", "image/png").status == 415
    assert upload(api, PNG, "text/plain").status == 415


def test_delete_an_upload(api, data_dir):
    name = upload(api).json()["file"]
    api.put("/api/settings", {"background": f"image:{name}"})
    api.delete(f"/api/backgrounds/{name}")
    assert name not in backgrounds(api)
    assert not (data_dir / "backgrounds" / name).exists()
    # It was the chosen background, so the default comes back.
    assert settings(api)["background"] == "scene:midnight"


def test_removing_a_built_in_photo_only_hides_it(api):
    built_in = backgrounds(api)[0]
    api.delete(f"/api/backgrounds/{built_in}")
    assert built_in not in backgrounds(api)
    # The photo is part of the app's code, so the file itself stays.
    assert (BUILTIN_BACKGROUNDS_DIR / built_in).exists()


def test_a_photo_taken_out_of_the_app_gives_way_to_the_default(api):
    # As if I'd chosen a built-in photo that a later update removed.
    gone = "0123456789abcdef0123456789abcdef.jpg"
    api.put("/api/settings", {"background": f"image:{gone}"})
    assert settings(api)["background"] == "scene:midnight"


def test_every_built_in_photo_has_its_credits(api):
    credits = api.bootstrap()["backgroundCredits"]
    photos = {path.name for path in BUILTIN_BACKGROUNDS_DIR.iterdir() if path.name != "credits.json"}
    assert set(credits) == photos                      # no photo without credits, and no stray credits
    for credit in credits.values():
        assert credit["title"] and credit["author"] and credit["source"].startswith("https://")
        # Only licences that let anyone use the photo, including in a paid app.
        assert credit["license"] in ("Public domain", "CC0", "CC BY 2.0", "CC BY 4.0")
        if credit["license"].startswith("CC BY"):
            assert credit["licenseUrl"].startswith("https://creativecommons.org/licenses/by/")


def test_bad_background_names(api):
    api.delete("/api/backgrounds/0123456789abcdef0123456789abcdef.png", status=404)
    assert api.send("GET", "/backgrounds/..%2fpomodoro.db").status == 404


def test_restore_default_settings(api):
    api.put("/api/settings", {
        "sound": False, "dayStartHour": 5, "timeFormat": "12h", "tabIcon": "frost",     # choices
        "theme": "light",
        "lastItemId": 2, "planMeasures": {"item:1": "minutes"}, "dayPanelOpen": True,   # remembered
    })
    built_in = backgrounds(api)[0]
    api.delete(f"/api/backgrounds/{built_in}")

    restored = api.post("/api/settings/reset", {})

    assert restored == settings(api)
    assert (restored["sound"], restored["dayStartHour"], restored["timeFormat"], restored["tabIcon"]) == \
        (True, 2, "24h", "line")
    assert restored["theme"] == "auto"
    # What the app remembers for me stays.
    assert (restored["lastItemId"], restored["planMeasures"], restored["dayPanelOpen"]) == \
        (2, {"item:1": "minutes"}, True)
    # A removed photo stays removed.
    assert built_in not in backgrounds(api)
