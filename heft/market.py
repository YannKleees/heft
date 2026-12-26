"""Nasdaq sessions and their results."""

import io
import urllib.request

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

URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=NASDAQCOM"
ZONE = "America/New_York"


class Exchange(AbstractHolidayCalendar):
    """Days on which the New York exchanges stay closed."""

    rules = [  # noqa: RUF012
        Holiday("New Year", month=1, day=1, observance=sunday_to_monday), USMartinLutherKingJr, USPresidentsDay,
        GoodFriday, USMemorialDay, Holiday("Juneteenth", month=6, day=19, observance=nearest_workday),
        Holiday("Independence Day", month=7, day=4, observance=nearest_workday), USLaborDay, USThanksgivingDay,
        Holiday("Christmas", month=12, day=25, observance=nearest_workday),
    ]


def returns():
    """
    Load the daily change of the Nasdaq Composite in percent.

    :return: Series by session date
    """
    with urllib.request.urlopen(URL, timeout=60) as res:
        df = pd.read_csv(io.BytesIO(res.read()), index_col=0, parse_dates=True)
    return (df["NASDAQCOM"].dropna().pct_change() * 100).dropna()


def sessions(start, end):
    """
    List the trading days between two dates.

    :param start: first date
    :param end: last date
    :return: DatetimeIndex
    """
    days = pd.offsets.CustomBusinessDay(calendar=Exchange())
    return pd.date_range(start, end, freq=days)


def window(day):
    """
    Find the hours whose news count for a session: from the last close until 9:00 in New York.

    The market opens at 9:30, so the forecast is always finished before.

    :param day: session date
    :return: tuple of start and end in UTC
    """
    before = sessions(day - pd.Timedelta(days=10), day - pd.Timedelta(days=1))[-1]
    start, end = before + pd.Timedelta(hours=16), day + pd.Timedelta(hours=9)
    return tuple(t.tz_localize(ZONE).tz_convert("UTC") for t in (start, end))
