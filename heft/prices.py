"""Prices around the clock from Hyperliquid and official closing values from FRED."""

import io
import json
import urllib.request

import pandas as pd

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
    with urllib.request.urlopen(req, timeout=30) as res:
        found = json.load(res)
    ends = pd.to_datetime([row["T"] + 1 for row in found], unit="ms", utc=True)
    return pd.Series([float(row["c"]) for row in found], ends, name=coin)


def official(name):
    """
    Load a daily series, such as the close of the Nasdaq 100.

    :param name: FRED series
    :return: Series by date
    """
    with urllib.request.urlopen(FRED + name, timeout=60) as res:
        df = pd.read_csv(io.BytesIO(res.read()), index_col=0, parse_dates=True)
    return df[name].dropna()


def at(series, time):
    """
    Look up the last known value at a moment, so nothing from the future can slip in.

    :param series: Series by time
    :param time: moment
    :return: value
    """
    return float(series[:time].iloc[-1])
