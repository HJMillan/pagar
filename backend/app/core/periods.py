import calendar
from datetime import date


def period_bounds(year: int, month: int | None = None) -> tuple[date, date]:
    """First and last day of a month, or of the whole year."""
    if month is None:
        return date(year, 1, 1), date(year, 12, 31)
    return date(year, month, 1), date(year, month, calendar.monthrange(year, month)[1])
