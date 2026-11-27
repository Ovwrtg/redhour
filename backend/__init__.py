"""The Redhour server: everything behind the web pages in static/.

    config.py   where files live; DataFolder, one person's database and uploads
    checks.py   checking what the browser sends (ApiError and the clean_… helpers)
    db.py       the database: its tables, connecting, upgrading old copies
    startup.py  getting the data folder ready: tables, first-run items, --demo data
    sandboxes.py  the demo's sandbox per visitor: making, finding, limits, cleanup
    web.py      the web server: serves pages and files, sends /api/ requests on
    api/        one file per kind of thing the app stores (sessions, tasks, …)
"""
