"""
Turn the price before the opening and the overnight news into a range for the close.

How far the price can move comes from the HAR model of Corsi (2009), extended by the volatility index: the swings of the
last day, week and month, the index and the size of the overnight move each get a learned weight. The Nasdaq 100 has its
own rule. All stocks share one, so it also works for companies that are too young to learn from.
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd

from heft.market import ZONE

RULE, STOCKS = Path(__file__).parent / "rule.json", Path(__file__).parent / "stocks.json"
NOISE = 0.05  # the contract and the official close differ by about this part of a usual day
FEWEST = 3  # stories needed before the news counts
LEVELS = [0.1, 0.25, 0.5, 0.75, 0.9]


def facts(swings, fear, days):
    """
    Collect what is known about swings at 9:00 on each session.

    FRED publishes the volatility index of a session only on the next morning after 9:00, so the one before it is used.

    :param swings: result of prices.swings by date
    :param fear: volatility index VXN by date
    :param days: session dates without a gap
    :return: DataFrame by date with the logarithms of the daily variance
    """
    spans = {"day": 1, "week": 5, "month": 22}
    past = pd.DataFrame({name: swings.rolling(span, min_periods=1).mean() for name, span in spans.items()})
    past = past.reindex(swings.index.union(days)).ffill().shift().reindex(days)
    past["fear"] = (fear.reindex(fear.index.union(days)).ffill().shift(2) ** 2 / 252).reindex(days)
    return np.log(past)


def jump(gap, month):
    """
    Say how large the move until 9:00 is. After a large one the rest of the day swings more, too.

    :param gap: move since the last close in percent
    :param month: logarithm of the mean daily variance of the last month
    :return: 0 for no move, more for larger ones
    """
    return np.log1p(np.square(gap) / np.exp(month))


def usual(known, rule):
    """
    Predict how far the price usually moves in a session.

    :param known: result of :func:`facts` with the column jump, see :func:`jump`
    :param rule: learned rule
    :return: Series in percent
    """
    return np.exp(rule["weights"][0] + (known * rule["weights"][1:]).sum(axis=1))


def hour(times):
    """
    Name the hour of the week class of each moment: working days 0 to 23, weekend 24.

    :param times: DatetimeIndex in UTC
    :return: array of class numbers
    """
    local = times.tz_convert(ZONE)
    weekend = (local.day_of_week == 5) | ((local.day_of_week == 4) & (local.hour >= 17)) | (
        (local.day_of_week == 6) & (local.hour < 18))
    return np.where(weekend, 24, local.hour)


def width(start, ends, rule):
    """
    Compare how far prices usually move until later moments with a usual session from 9:00 to 16:00.

    :param start: moment of the forecast
    :param ends: later moments
    :param rule: learned rule with the usual squared move of each hour
    :return: array, 1 is as uncertain as a whole session
    """
    steps = pd.date_range(start, max(ends), freq="15min")
    moves = np.array(rule["hours"])[hour(steps)] / 4
    total = np.concatenate([[0], np.cumsum(moves)])
    return np.sqrt(total[[steps.searchsorted(end) for end in ends]])


def shift(tones, rule):
    """
    Turn the tones of the overnight stories into a small move of the forecast.

    :param tones: list with one tone per story
    :param rule: learned rule
    :return: move in percent
    """
    return rule["news"] * sum(tones) / len(tones) if len(tones) >= FEWEST else 0.0


def chance(middle, spread, rule):
    """
    Read the chance of a higher close from the same range that the chart shows.

    :param middle: expected move since the last close in percent
    :param spread: usual size of the remaining move in percent
    :param rule: learned rule
    :return: chance between 0.01 and 0.99
    """
    return float(np.clip(np.interp(middle / spread, -np.array(rule["shape"])[::-1], rule["levels"]), 0.01, 0.99))


def edges(middle, spread, rule):
    """
    Give the levels that split the possible closes into the parts of LEVELS.

    :param middle: expected move in percent
    :param spread: usual size of the remaining move in percent
    :param rule: learned rule
    :return: array of moves in percent
    """
    return middle + spread * np.interp(LEVELS, rule["levels"], rule["shape"])


def load(path=RULE):
    """
    Read a learned rule.

    :param path: RULE or STOCKS
    :return: dict with news, weights, hours, levels and shape
    """
    return json.loads(path.read_text())
