"""The web server itself: pages, files, and how it refuses bad requests."""
import http.client


def test_home_page(api):
    response = api.send("GET", "/")
    assert response.status == 200
    assert response.headers["Content-Type"] == "text/html; charset=utf-8"
    assert b"<html" in response.body


def test_static_file(api):
    response = api.send("GET", "/static/app.js")
    assert response.status == 200
    assert response.headers["Content-Type"].startswith("text/javascript")
    # Stops browsers from guessing a different type than the one sent.
    assert response.headers["X-Content-Type-Options"] == "nosniff"


def test_cannot_climb_out_of_the_static_folder(api):
    assert api.send("GET", "/static/../server.py").status == 404
    assert api.send("GET", "/static/../../../../etc/passwd").status == 404


def test_unknown_addresses(api):
    assert api.send("GET", "/nothing-here").status == 404
    assert api.get("/api/nothing-here", status=404) == {"error": "Not found"}


def test_only_get_for_pages(api):
    assert api.send("POST", "/", {}).status == 405


def test_api_only_accepts_json(api):
    # A form on another website can't send this type without the browser's
    # permission, which is what keeps other sites from posting here.
    response = api.send("POST", "/api/groups", b"name=Hacked", content_type="application/x-www-form-urlencoded")
    assert response.status == 415


def test_broken_json(api):
    assert api.send("POST", "/api/groups", b"{not json", content_type="application/json").status == 400
    assert api.send("POST", "/api/groups", [1, 2]).status == 400


def test_too_large_request(api):
    # Only claims a large body, without sending one: the server must refuse
    # from the Content-Length header alone, before reading anything.
    connection = http.client.HTTPConnection(api.base_url.removeprefix("http://"))
    connection.putrequest("POST", "/api/groups")
    connection.putheader("Content-Type", "application/json")
    connection.putheader("Content-Length", str(2 * 1024 * 1024))
    connection.endheaders()
    response = connection.getresponse()
    assert response.status == 413
    connection.close()


def test_bootstrap_has_everything_the_page_needs(api):
    data = api.bootstrap()
    assert set(data) == {
        "groups", "items", "presets", "goals", "tasks", "settings", "backgrounds", "backgroundCredits", "demo",
    }
    assert data["demo"] is None                  # the personal instance: no demo banner


def test_a_post_without_a_body_is_refused(api):
    # The page must always send JSON, even an empty {}: see read_json in backend/web.py.
    assert api.send("POST", "/api/settings/reset").status == 415
    assert api.send("POST", "/api/settings/reset", {}).status == 200
