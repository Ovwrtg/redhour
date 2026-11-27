"""The web server: sends the pages and files, and passes /api/ requests on."""
import json
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

from .api import ROUTES
from .api.settings import BACKGROUND_FILE_RE, add_background, background_path
from .checks import ApiError
from .config import STATIC_DIR
from .db import connect
from .sandboxes import COOKIE

MAX_JSON_BYTES = 1024 * 1024
MAX_IMAGE_BYTES = 25 * 1024 * 1024
# Asks search engines not to call the API. Well-behaved crawlers (Google's included)
# respect it, so they never make demo sandboxes. It's a request, not a wall.
ROBOTS_TXT = b"User-agent: *\nDisallow: /api/\n"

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
        """Which DataFolder this request is for: the personal instance's only one, or in
        the demo, this visitor's sandbox (None if they don't have one yet)."""
        if self.server.sandboxes is None:
            return self.server.data_folder
        return self.server.sandboxes.open(self.read_cookie(COOKIE))

    def read_cookie(self, name):
        try:
            morsel = SimpleCookie(self.headers.get("Cookie", "")).get(name)
        except CookieError:
            return None
        return morsel.value if morsel else None

    def client_ip(self):
        """The visitor's address. Behind Cloudflare, every request seems to come from the
        tunnel, so Cloudflare passes the real address in this header. That's only
        trustworthy because the demo can be reached through Cloudflare alone (Step 10),
        and Cloudflare always sets the header itself."""
        return self.headers.get("CF-Connecting-IP") or self.client_address[0]

    def api_folder(self, method, path):
        """data_folder() for an API request. In the demo, the page's first request makes
        the visitor's sandbox and hands their browser the cookie for it."""
        sandboxes = self.server.sandboxes
        folder = self.data_folder()
        if sandboxes is None:
            return folder
        if folder is None:
            if (method, path) != ("GET", "/api/bootstrap"):
                raise ApiError(401, "This demo has ended or couldn't be found. Reload the page to start a "
                                    "fresh one. (The demo needs cookies to keep your changes.)")
            folder = self.new_sandbox()
        elif method != "GET" and sandboxes.too_big(folder):
            raise ApiError(507, "This demo has reached its size limit, so changes can't be saved.")
        return folder

    # ---- sending ---------------------------------------------------------

    def send_bytes(self, status, data, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-cache")
        if self.new_cookie:
            self.send_header("Set-Cookie", self.new_cookie)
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

    def new_sandbox(self):
        """Makes a sandbox for this visitor and hands their browser the cookie for it."""
        sandboxes = self.server.sandboxes
        sandbox_id, folder = sandboxes.create(self.client_ip(), self.headers.get("X-Time-Zone"))
        # HttpOnly: the page's JavaScript can't read it, so a bug can't leak it.
        # SameSite=Lax: other websites can't make the browser use it on their behalf.
        # Secure (over HTTPS, which is how Cloudflare serves the demo): never sent unencrypted.
        secure = "; Secure" if self.headers.get("X-Forwarded-Proto") == "https" else ""
        self.new_cookie = (f"{COOKIE}={sandbox_id}; Max-Age={sandboxes.lifetime}; Path=/; "
                           f"HttpOnly; SameSite=Lax{secure}")
        return folder

    def start_over(self):
        """The demo's Start over: a fresh sandbox, then the old one deleted. A fresh one
        counts towards the hourly limit, so this can't be used to get around it."""
        if self.server.sandboxes is None:
            raise ApiError(404, "Not found")
        self.read_json()                    # JSON only, like every change: see read_json
        old = self.read_cookie(COOKIE)
        self.new_sandbox()
        self.server.sandboxes.delete(old)
        return {"ok": True}

    def upload_background(self, folder):
        if not self.headers.get("Content-Type", "").startswith("image/"):
            raise ApiError(415, "Expected an image")
        return in_transaction(folder, add_background, self.read_body(MAX_IMAGE_BYTES))

    # ---- routing ---------------------------------------------------------

    def handle_api(self, method, path, query):
        if method == "POST" and path == "/api/demo/start-over":
            return self.start_over()
        if method == "POST" and path == "/api/backgrounds":
            if self.server.sandboxes is not None:
                raise ApiError(403, "Uploading pictures is turned off in the demo.")
            return self.upload_background(self.api_folder(method, path))
        folder = self.api_folder(method, path)
        for route_method, pattern, handler in ROUTES:
            match = pattern.match(path)
            if route_method == method and match:
                args = [int(a) if a.isdigit() else a for a in match.groups()]
                body = self.read_json() if method in ("POST", "PATCH", "PUT") else {}
                return in_transaction(folder, handler, body, query, *args)
        raise ApiError(404, "Not found")

    def dispatch(self, method):
        url = urlsplit(self.path)
        self.new_cookie = None
        try:
            if url.path.startswith("/api/"):
                self.send_json(200, self.handle_api(method, url.path, parse_qs(url.query)))
            elif method != "GET":
                self.send_json(405, {"error": "Method not allowed"})
            elif url.path == "/":
                self.send_file(STATIC_DIR / "index.html")
            elif url.path == "/robots.txt":
                self.send_bytes(200, ROBOTS_TXT, "text/plain; charset=utf-8")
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
    """The server: answers each request in its own thread, with a Handler.

    Give it either data_folder (the personal instance: one person's data) or sandboxes
    (the demo: a sandbox per visitor).
    """

    def __init__(self, address, data_folder=None, sandboxes=None):
        super().__init__(address, Handler)
        self.data_folder = data_folder
        self.sandboxes = sandboxes
