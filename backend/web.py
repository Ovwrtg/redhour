"""The web server: sends the pages and files, and passes /api/ requests on."""
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

from .api import ROUTES
from .api.settings import BACKGROUND_FILE_RE, add_background, background_path
from .checks import ApiError
from .config import STATIC_DIR
from .db import connect

MAX_JSON_BYTES = 1024 * 1024
MAX_IMAGE_BYTES = 25 * 1024 * 1024

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
}


def in_transaction(folder, action, *args):
    """Runs action(db, *args) on this data folder's database. If it fails, none of its
    changes are kept."""
    db = connect(folder)
    try:
        with db:
            return action(db, *args)
    finally:
        db.close()


class Handler(BaseHTTPRequestHandler):
    """Handles one request. The server makes a new Handler for every request."""
    server_version = "Redhour/1.0"

    def log_message(self, *args):
        pass

    def data_folder(self):
        """Which DataFolder this request is for. The personal instance has only one."""
        return self.server.data_folder

    # ---- sending ---------------------------------------------------------

    def send_bytes(self, status, data, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def send_json(self, status, payload):
        self.send_bytes(status, json.dumps(payload).encode(), "application/json")

    def send_file(self, path):
        if not path.is_file():
            self.send_json(404, {"error": "Not found"})
            return
        content_type = CONTENT_TYPES.get(path.suffix, "application/octet-stream")
        self.send_bytes(200, path.read_bytes(), content_type)

    # ---- receiving -------------------------------------------------------

    def read_body(self, limit):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ApiError(400, "Bad Content-Length") from None
        if length > limit:
            self.close_connection = True
            raise ApiError(413, "That file is too large")
        return self.rfile.read(length)

    def read_json(self):
        # Requiring this type also stops other websites from posting here,
        # because browsers refuse to send it cross-site without permission.
        content_type = self.headers.get("Content-Type", "")
        if not content_type.startswith("application/json"):
            raise ApiError(415, "Expected JSON")
        try:
            body = json.loads(self.read_body(MAX_JSON_BYTES) or b"{}")
        except json.JSONDecodeError:
            raise ApiError(400, "Invalid JSON") from None
        if not isinstance(body, dict):
            raise ApiError(400, "Expected a JSON object")
        return body

    def upload_background(self, folder):
        if not self.headers.get("Content-Type", "").startswith("image/"):
            raise ApiError(415, "Expected an image")
        return in_transaction(folder, add_background, self.read_body(MAX_IMAGE_BYTES))

    # ---- routing ---------------------------------------------------------

    def handle_api(self, method, path, query):
        folder = self.data_folder()
        if method == "POST" and path == "/api/backgrounds":
            return self.upload_background(folder)
        for route_method, pattern, handler in ROUTES:
            match = pattern.match(path)
            if route_method == method and match:
                args = [int(a) if a.isdigit() else a for a in match.groups()]
                body = self.read_json() if method in ("POST", "PATCH", "PUT") else {}
                return in_transaction(folder, handler, body, query, *args)
        raise ApiError(404, "Not found")

    def dispatch(self, method):
        url = urlsplit(self.path)
        try:
            if url.path.startswith("/api/"):
                self.send_json(200, self.handle_api(method, url.path, parse_qs(url.query)))
            elif method != "GET":
                self.send_json(405, {"error": "Method not allowed"})
            elif url.path == "/":
                self.send_file(STATIC_DIR / "index.html")
            elif url.path.startswith("/static/"):
                path = (STATIC_DIR / url.path.removeprefix("/static/")).resolve()
                # Refuses paths like /static/../server.py that climb out of the folder.
                if path.is_relative_to(STATIC_DIR):
                    self.send_file(path)
                else:
                    self.send_json(404, {"error": "Not found"})
            elif url.path.startswith("/backgrounds/"):
                filename = url.path.removeprefix("/backgrounds/")
                if BACKGROUND_FILE_RE.match(filename):
                    self.send_file(background_path(self.data_folder(), filename))
                else:
                    self.send_json(404, {"error": "Not found"})
            else:
                self.send_json(404, {"error": "Not found"})
        except ApiError as error:
            self.send_json(error.status, {"error": error.message})

    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")

    def do_PATCH(self):
        self.dispatch("PATCH")

    def do_PUT(self):
        self.dispatch("PUT")

    def do_DELETE(self):
        self.dispatch("DELETE")


class RedhourServer(ThreadingHTTPServer):
    """The server: answers each request in its own thread, with a Handler."""

    def __init__(self, address, data_folder):
        super().__init__(address, Handler)
        self.data_folder = data_folder
