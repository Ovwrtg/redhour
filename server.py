#!/usr/bin/env python3
"""Redhour, a Pomodoro tracker: a small local web server backed by one SQLite file.

    python3 server.py          # your real data, in ./data
    python3 server.py --demo   # the public demo: a private sandbox of fake data for each
                               # visitor, in ./demo-data/sandboxes, deleted after 4 days

Uses only the Python standard library, so there is nothing to install.
The server's code lives in the backend/ folder.
"""
import argparse
import signal
from pathlib import Path

from backend.config import ROOT, DataFolder
from backend.sandboxes import Sandboxes
from backend.startup import initialize
from backend.web import RedhourServer


def stop(_signal, _frame):
    raise KeyboardInterrupt


def main():
    parser = argparse.ArgumentParser(description="Redhour, a Pomodoro tracker")
    parser.add_argument("--host", default="127.0.0.1", help="address to listen on")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--data", type=Path, help="folder for the database and images")
    parser.add_argument("--demo", action="store_true", help="the public demo: a sandbox per visitor")
    args = parser.parse_args()

    data_dir = (args.data or ROOT / ("demo-data" if args.demo else "data")).resolve()
    if args.demo:
        sandboxes = Sandboxes(data_dir / "sandboxes")
        sandboxes.start_cleanup()
        server = RedhourServer((args.host, args.port), sandboxes=sandboxes)
        where = f"Demo mode, a sandbox per visitor in: {sandboxes.root}"
    else:
        folder = DataFolder(data_dir)
        initialize(folder, demo=False)
        server = RedhourServer((args.host, args.port), data_folder=folder)
        where = f"Data folder: {folder.path}"
    # Docker (and systemd) ask a program to stop with SIGTERM rather than Ctrl+C.
    # Treat both the same, so the server always closes cleanly.
    signal.signal(signal.SIGTERM, stop)
    print(f"Redhour is running at http://{args.host}:{args.port}  (Ctrl+C to stop)")
    print(where)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
