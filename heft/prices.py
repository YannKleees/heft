"""Prices around the clock from Hyperliquid and official closing values from FRED."""

import io
import json
import urllib.request

import pandas as pd

from heft import download

HYPERLIQUID = "https://api.hyperliquid.xyz/info"
FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id="
NASDAQ = "xyz:XYZ100"  # contract on the Nasdaq 100 that trades day and night


def candles(coin, interval, start):
    """
    Load the price of a contract. The source keeps the last 5000 candles.

    :param coin: name of the contract
    :param interval: length of a candle, such as 15m or 1h
    :param start: first time in UTC
    :return: Series of closing prices by the time at which each candle ended
    """
    ask = {"coin": coin, "interval": interval, "startTime": int(start.timestamp() * 1000), "endTime": 2**42}
    body = json.dumps({"type": "candleSnapshot", "req": ask}).encode()
    req = urllib.request.Request(HYPERLIQUID, body, {"Content-Type": "application/json"})
    found = json.loads(download.read(req))
    ends = pd.to_datetime([row["T"] + 1 for row in found], unit="ms", utc=True)
    return pd.Series([float(row["c"]) for row in found], ends, name=coin)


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
