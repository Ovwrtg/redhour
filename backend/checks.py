"""Checking what the browser sends before it reaches the database.

Every check either returns a clean value or raises ApiError, which web.py
turns into an error message for the page to show.
"""
import re
from datetime import datetime


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


def int_in(value, low, high, field):
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
        raise ApiError(400, f"{field} must be a whole number from {low} to {high}")
    return value


def clean_name(value):
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= 80:
        raise ApiError(400, "Name must be 1 to 80 characters")
    return value.strip()


def clean_note(value):
    if not isinstance(value, str) or len(value) > 500:
        raise ApiError(400, "Note must be at most 500 characters")
    return value.strip()


def clean_color(value):
    return int_in(value, 1, 8, "Color")


def clean_day(value, field="day"):
    # The strict pattern matters: days are compared as text, so "2026-1-5" would sort wrongly.
    try:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            raise ValueError
        datetime.strptime(value, "%Y-%m-%d")
    except (TypeError, ValueError):
        raise ApiError(400, f"{field} must be a date written as YYYY-MM-DD") from None
    return value


def require(db, table, row_id):
    """The row with this id, or a "Not found" error."""
    row = db.execute(f"SELECT * FROM {table} WHERE id = ?", (row_id,)).fetchone()
    if row is None:
        raise ApiError(404, "Not found")
    return row
