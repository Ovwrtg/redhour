# The recipe for Redhour's image: the app's code plus the Python it needs.
# Build it with `docker compose build` (see compose.yaml).

# Start from an official, minimal Debian with Python 3.14 installed.
FROM python:3.14-slim

# Don't write .pyc cache files (the code folder is read-only when running),
# and print output straight away so `docker compose logs` shows it.
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# Only the code the app needs. Data never goes into the image: it's mounted at /data
# when the container starts (and .dockerignore keeps private folders out regardless).
COPY server.py ./
COPY backend ./backend
COPY static ./static

# Run as an ordinary user, never as root.
USER 1000:1000

EXPOSE 8765

# 0.0.0.0 means "accept connections from outside the container"; compose.yaml decides
# who on the host can actually reach it.
ENTRYPOINT ["python3", "server.py", "--host", "0.0.0.0", "--port", "8765", "--data", "/data"]
