"""Prices around the clock from Hyperliquid and official closing values from FRED."""

import io
import json
import urllib.request

import numpy as np
import pandas as pd

from heft import download
from heft.market import ZONE, sessions

HYPERLIQUID = "https://api.hyperliquid.xyz/info"
FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id="
NASDAQ = "xyz:XYZ100"  # contract on the Nasdaq 100 that trades day and night


def bars(coin, interval, start):
    """
    Load the price of a contract. The source keeps the last 5000 bars.

    :param coin: name of the contract
    :param interval: length of a bar, such as 15m or 1h
    :param start: first time in UTC
    :return: DataFrame with open, high, low and close by the time at which each bar ended
    """
    ask = {"coin": coin, "interval": interval, "startTime": int(start.timestamp() * 1000), "endTime": 2**42}
    body = json.dumps({"type": "candleSnapshot", "req": ask}).encode()
    req = urllib.request.Request(HYPERLIQUID, body, {"Content-Type": "application/json"})
    df = pd.DataFrame(json.loads(download.read(req)))
    ends = pd.DatetimeIndex(pd.to_datetime(df["T"] + 1, unit="ms", utc=True), name="time")
    names = {"o": "open", "h": "high", "l": "low", "c": "close"}
    return df[list(names)].astype(float).rename(columns=names).set_index(ends)


def swings(daily):
    """
    Estimate how much a price swung in each session from its four daily prices (Garman and Klass, 1980).

    :param daily: DataFrame with open, high, low and close by date
    :return: Series of the variance in percent squared
    """
    span, change = np.log(daily["high"] / daily["low"]), np.log(daily["close"] / daily["open"])
    return (1e4 * (0.5 * span**2 - (2 * np.log(2) - 1) * change**2)).clip(lower=0.01).rename("swing")


def daily(hourly):
    """
    Sum up the hours from 9:00 to 16:00 in New York.

    :param hourly: result of :func:`bars` for one hour
    :return: DataFrame with open, high, low and close by session date
    """
    starts = (hourly.index - pd.Timedelta(hours=1)).tz_convert(ZONE).tz_localize(None)
    inside = (starts.hour >= 9) & (starts.hour < 16)
    parts = hourly[inside].groupby(starts[inside].normalize())
    df = parts.agg({"open": "first", "high": "max", "low": "min", "close": "last"})
    return df[df.index.isin(sessions(df.index[0], df.index[-1]))]


def newest():
    """
    Load the price of every contract at this moment.

    :return: dict of prices by name
    """
    req = urllib.request.Request(HYPERLIQUID, b'{"type": "allMids", "dex": "xyz"}', {"Content-Type": "application/json"})
    return {name: float(price) for name, price in json.loads(download.read(req, timeout=10, tries=1)).items()}


def official(name):
    """
    Load a daily series, such as the close of the Nasdaq 100.

    :param name: FRED series
    :return: Series by date
    """
    df = pd.read_csv(io.BytesIO(download.read(FRED + name)), index_col=0, parse_dates=True)
    return df[name].dropna()


def at(series, time):
    """
    Look up the last known value at a moment, so nothing from the future can slip in.

    :param series: Series by time
    :param time: moment
    :return: value
    """
    return float(series[:time].iloc[-1])


def move(series, start, end):
    """
    Measure how far a price moved between two moments.

    :param series: Series by time
    :param start: first moment
    :param end: last moment
    :return: change in percent
    """
    return 100 * (at(series, end) / at(series, start) - 1)


def path(series, start, end):
    """
    List how a price moved since a moment.

    :param series: Series by time
    :param start: first moment, where the change is 0
    :param end: last moment
    :return: list of pairs of time and change in percent
    """
    part = series[start:end]
    part = 100 * (part[part.index > start] / at(series, start) - 1)
    return [(start, 0.0), *zip(part.index, part.tolist(), strict=True)]
