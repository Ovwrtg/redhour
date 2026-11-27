"""What every test can use. pytest reads this file by itself before running the tests.

The `api` fixture starts a real Redhour server, on a free port, with an empty data
folder of its own, so each test begins from a fresh first run and can't disturb
another. The tests then talk to it over HTTP, the way the pages do.
"""
import json
import threading
import urllib.request
from datetime import datetime, timedelta
from urllib.error import HTTPError

import pytest

from backend.config import DataFolder
from backend.startup import initialize
from backend.web import RedhourServer


class Response:
    def __init__(self, status, headers, body):
        self.status = status
        self.headers = headers
        self.body = body

    def json(self):
        return json.loads(self.body)


class Client:
    """Sends requests to the test server."""

    def __init__(self, base_url):
        self.base_url = base_url

    def send(self, method, path, body=None, content_type=None):
        """Any request. A dict or list is sent as JSON, bytes as they are."""
        headers = {}
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
            content_type = content_type or "application/json"
        if content_type:
            headers["Content-Type"] = content_type
        request = urllib.request.Request(self.base_url + path, data=body, method=method, headers=headers)
        try:
            with urllib.request.urlopen(request) as reply:
                return Response(reply.status, reply.headers, reply.read())
        except HTTPError as error:
            # urllib treats 4xx and 5xx answers as exceptions; here they're just answers.
            with error:
                return Response(error.code, error.headers, error.read())

    def call(self, method, path, body=None, status=200):
        """A JSON request that must get `status` back. Returns the JSON reply."""
        if body is None and method in ("POST", "PATCH", "PUT"):
            body = {}
        response = self.send(method, path, body)
        assert response.status == status, response.body
        return response.json()

    def get(self, path, status=200):
        return self.call("GET", path, status=status)

    def post(self, path, body=None, status=200):
        return self.call("POST", path, body, status)

    def patch(self, path, body=None, status=200):
        return self.call("PATCH", path, body, status)

    def put(self, path, body=None, status=200):
        return self.call("PUT", path, body, status)

    def delete(self, path, status=200):
        return self.call("DELETE", path, status=status)

    def bootstrap(self):
        return self.get("/api/bootstrap")


@pytest.fixture
def data_dir(tmp_path):
    """An empty folder for this test only. pytest makes it and cleans it up."""
    return tmp_path / "data"


@pytest.fixture
def make_api():
    """A factory: make_api(path) starts a server for that data folder and returns its
    Client. A test can start several. All of them stop when the test ends."""
    servers = []

    def start(path):
        folder = DataFolder(path)
        initialize(folder, demo=False)
        # Port 0 asks the system for any free port.
        server = RedhourServer(("127.0.0.1", 0), folder)
        # Checking for "shut down" every 0.01 s instead of every 0.5 s keeps the tests fast.
        thread = threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True)
        thread.start()
        servers.append((server, thread))
        return Client(f"http://127.0.0.1:{server.server_address[1]}")

    yield start
    # Everything after yield runs when the test has finished, passed or failed.
    for server, thread in servers:
        server.shutdown()
        server.server_close()
        thread.join()


@pytest.fixture
def api(make_api, data_dir):
    """One server with an empty data folder: what most tests need."""
    return make_api(data_dir)


@pytest.fixture
def day():
    """day(0) is today as YYYY-MM-DD, day(1) tomorrow, day(-1) yesterday.

    "Today" as the app sees it: the day starts at 2 AM, the default setting.
    """
    today = (datetime.now() - timedelta(hours=2)).date()
    return lambda offset: (today + timedelta(days=offset)).isoformat()
