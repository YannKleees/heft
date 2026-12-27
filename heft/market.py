"""Trading days and hours in New York."""

import pandas as pd
from pandas.tseries.holiday import (
    AbstractHolidayCalendar,
    GoodFriday,
    Holiday,
    USLaborDay,
    USMartinLutherKingJr,
    USMemorialDay,
    USPresidentsDay,
    USThanksgivingDay,
    nearest_workday,
    sunday_to_monday,
)

ZONE = "America/New_York"


class Exchange(AbstractHolidayCalendar):
    """Days on which the New York exchanges stay closed."""

    rules = [  # noqa: RUF012
        Holiday("New Year", month=1, day=1, observance=sunday_to_monday), USMartinLutherKingJr, USPresidentsDay,
        GoodFriday, USMemorialDay,
        Holiday("Juneteenth", month=6, day=19, observance=nearest_workday, start_date="2022-01-01"),
        Holiday("Independence Day", month=7, day=4, observance=nearest_workday), USLaborDay, USThanksgivingDay,
        Holiday("Christmas", month=12, day=25, observance=nearest_workday),
    ]


DAYS = pd.offsets.CustomBusinessDay(calendar=Exchange())


def sessions(start, end):
    """
    List the trading days between two dates.

    :param start: first date
    :param end: last date
    :return: DatetimeIndex
    """
    return pd.date_range(start, end, freq=DAYS)


def before(day):
    """
    Find the session before a day.

    :param day: date
    :return: session date
    """
    return sessions(day - pd.Timedelta(days=10), day - pd.Timedelta(days=1))[-1]


def moment(day, hours):
    """
    Turn a clock time in New York into UTC.

    :param day: date
    :param hours: hours since midnight
    :return: time in UTC
    """
    return (day + pd.Timedelta(hours=hours)).tz_localize(ZONE).tz_convert("UTC")


def opening(day):
    """
    Tell when a session opens.

    :param day: session date
    :return: time in UTC
    """
    return moment(day, 9.5)


def closing(day):
    """
    Find the closing time of a session. The day after Thanksgiving, 3 July and 24 December end at 13:00.

    :param day: session date
    :return: time in UTC
    """
    friday = day.month == 11 and day.dayofweek == 4 and 23 <= day.day <= 29
    early = friday or (day.month, day.day) in {(7, 3), (12, 24)}
    return moment(day, 13 if early else 16)


def window(day):
    """
    Find the hours whose news count for a session: from the last close until 9:00 in New York.

    The market opens at 9:30, so the forecast is always finished before.

    :param day: session date
    :return: tuple of start and end in UTC
    """
    return closing(before(day)), moment(day, 9)
