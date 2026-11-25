#!/usr/bin/env python3
"""Redhour, a Pomodoro tracker: a small local web server backed by one SQLite file.

    python3 server.py          # your real data, in ./data
    python3 server.py --demo   # fake data for trying the stats, in ./demo-data

Uses only the Python standard library, so there is nothing to install.
The server's code lives in the backend/ folder.
"""
import argparse
import signal
from http.server import ThreadingHTTPServer
from pathlib import Path

from backend.config import ROOT
from backend.startup import initialize
from backend.web import Handler


def stop(_signal, _frame):
    raise KeyboardInterrupt


def main():
    parser = argparse.ArgumentParser(description="Redhour, a Pomodoro tracker")
    parser.add_argument("--host", default="127.0.0.1", help="address to listen on")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--data", type=Path, help="folder for the database and images")
    parser.add_argument("--demo", action="store_true", help="use separate fake data")
    args = parser.parse_args()

    data_dir = args.data or ROOT / ("demo-data" if args.demo else "data")
    initialize(data_dir.resolve(), args.demo)
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    # Docker (and systemd) ask a program to stop with SIGTERM rather than Ctrl+C.
    # Treat both the same, so the server always closes cleanly.
    signal.signal(signal.SIGTERM, stop)
    print(f"Redhour is running at http://{args.host}:{args.port}  (Ctrl+C to stop)")
    print(f"Data folder: {data_dir.resolve()}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
