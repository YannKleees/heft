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
        GoodFriday, USMemorialDay, Holiday("Juneteenth", month=6, day=19, observance=nearest_workday),
        Holiday("Independence Day", month=7, day=4, observance=nearest_workday), USLaborDay, USThanksgivingDay,
        Holiday("Christmas", month=12, day=25, observance=nearest_workday),
    ]


def sessions(start, end):
    """
    List the trading days between two dates.

    :param start: first date
    :param end: last date
    :return: DatetimeIndex
    """
    days = pd.offsets.CustomBusinessDay(calendar=Exchange())
    return pd.date_range(start, end, freq=days)


def closing(day):
    """
    Find the closing time of a session. The day after Thanksgiving, 3 July and 24 December end at 13:00.

    :param day: session date
    :return: time in UTC
    """
    friday = day.month == 11 and day.dayofweek == 4 and 23 <= day.day <= 29
    early = friday or (day.month, day.day) in {(7, 3), (12, 24)}
    return (day + pd.Timedelta(hours=13 if early else 16)).tz_localize(ZONE).tz_convert("UTC")


def window(day):
    """
    Find the hours whose news count for a session: from the last close until 9:00 in New York.

    The market opens at 9:30, so the forecast is always finished before.

    :param day: session date
    :return: tuple of start and end in UTC
    """
    before = sessions(day - pd.Timedelta(days=10), day - pd.Timedelta(days=1))[-1]
    return closing(before), (day + pd.Timedelta(hours=9)).tz_localize(ZONE).tz_convert("UTC")
