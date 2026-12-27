"""Make the saved sessions in ``data`` from the raw sources. Takes about 15 minutes and downloads 950 MB."""

import csv
import io
import json
import re
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd
from remotezip import RemoteZip

from evaluate import DURING, HOURS, PAST, RECENT, SWINGS, usual
from heft import forecast, market, news, prices
from heft.assets import ASSETS, NASDAQ
from heft.desk import Desk
from heft.sessions import SEASON
from stocks import COMPANIES, COMPANY_HOURS, COMPANY_NEWS, COMPANY_PAST, COMPANY_RECENT

FNSPID = "https://huggingface.co/datasets/Zihan1004/FNSPID/resolve/main/"
HISTORY = FNSPID + "Stock_news/All_external.csv"
SIZE, PARTS, CHUNK = 5_731_397_037, 72, 8_000_000
BY_COMPANY = 345_000_000  # the first part of the file is sorted by company
ROW = re.compile(r'\n(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)(?: UTC)?,("(?:[^"]|"")*"|[^,\n]*),')


def part(number):
    """
    Download one slice of the news history and read the times and headlines in it.

    :param number: slice number
    :return: list of time and title pairs
    """
    start = SIZE * number // PARTS
    req = urllib.request.Request(HISTORY, headers={"Range": f"bytes={start}-{start + CHUNK}"})
    with urllib.request.urlopen(req, timeout=120) as res:
        text = res.read().decode("utf8", "ignore")
    return [(when, title.strip('"').replace('""', '"')) for when, title in ROW.findall(text)]


def history():
    """
    Load a sample of market headlines from 2007 to 2020.

    The file calls its times UTC, but "Wall St opens" appears at 9:34, so they are
    New York times. Headlines without a clock time are dropped.

    :return: DataFrame with the columns time, source, title and url, oldest first
    """
    path = news.CACHE / "history.parquet"
    if not path.exists():
        news.CACHE.mkdir(exist_ok=True)
        with ThreadPoolExecutor(3) as pool:
            found = [row for rows in pool.map(part, range(PARTS)) for row in rows]
        df = pd.DataFrame(found, columns=["time", "title"]).drop_duplicates("title")
        df = df[df["title"].str.contains(ASSETS[NASDAQ].about) & df["title"].str.len().between(20, 200)]
        df["time"] = pd.to_datetime(df["time"])
        df = df[(df["time"] > "2007") & (df["time"] != df["time"].dt.normalize())]
        df["time"] = df["time"].dt.tz_localize(market.ZONE, ambiguous=True, nonexistent="shift_forward")
        df.assign(source="", url="", time=df["time"].dt.tz_convert("UTC")).sort_values("time").to_parquet(path)
    return pd.read_parquet(path)


def fund():
    """
    Load daily prices of QQQ, the fund that follows the Nasdaq 100.

    The opening stands in for the price before the session, which nobody recorded for free back then.

    :return: DataFrame by date with gap, the move until the opening, and rest, the move after it, in percent, and swings
    """
    path = news.CACHE / "fund.csv"
    if not path.exists():
        with RemoteZip(FNSPID + "Stock_price/full_history.zip") as files:
            path.write_bytes(files.read("full_history/QQQ.csv"))
    df = pd.read_csv(io.BytesIO(path.read_bytes()), index_col="date", parse_dates=True).sort_index()
    moves = pd.DataFrame({
        "gap": 100 * (df["open"] / df["close"].shift() - 1), "rest": 100 * (df["close"] / df["open"] - 1),
        "change": 100 * (df["close"] / df["close"].shift() - 1),
    }).dropna()
    return moves, prices.swings(df)


def companies(files):
    """
    Load daily prices of the companies that the rule for stocks learns from.

    :param files: opened archive of FNSPID prices
    :return: DataFrame by date with the stock, the move until the opening, the move after it and the swing
    """
    rows, names = [], {path.upper(): path for path in files.namelist()}
    for name in COMPANIES:
        path = names[f"FULL_HISTORY/{name}.CSV"]
        df = pd.read_csv(files.open(path), index_col="date", parse_dates=True).sort_index()["2005":"2023"]
        df = df[~df.index.duplicated() & (df["low"] > 0) & (df["high"] > df["low"]) & (df["open"] > 0)]
        rows.append(pd.DataFrame({
            "stock": name, "gap": 100 * (df["open"] / df["close"].shift() - 1),
            "rest": 100 * (df["close"] / df["open"] - 1), "swing": prices.swings(df),
        }).dropna())
    df = pd.concat(rows)
    return df[df["gap"].abs() < 40]  # the source mixes up some stock splits


def company_news(tone, days):
    """
    Judge the headlines about the companies. The archive only knows their dates, so each counts for the next session.

    :param tone: Tone
    :param days: session dates
    :return: DataFrame by date and stock with the number of headlines and their mean tone
    """
    req = urllib.request.Request(HISTORY, headers={"Range": f"bytes=0-{BY_COMPANY}"})
    with urllib.request.urlopen(req, timeout=600) as res:
        rows = csv.reader(res.read().decode("utf8", "ignore").splitlines())
        found = [(row[0][:10], row[2], row[1]) for row in rows if len(row) > 3]
    df = pd.DataFrame(found, columns=["date", "stock", "title"]).replace({"stock": {"GOOG": "GOOGL"}})
    df = df.drop_duplicates(["stock", "title"])
    df = df[df["stock"].isin(COMPANIES) & df["date"].str.match(r"\d{4}-\d\d-\d\d$")]
    places = days.searchsorted(pd.to_datetime(df["date"]), side="right")
    df = df[places < len(days)].assign(date=days[places[places < len(days)]])
    return df.assign(tone=tone(df["title"].tolist())).groupby(["date", "stock"])["tone"].agg(headlines="size", tone="mean")


def contracts():
    """
    Measure the sessions of 2026 on the contracts that trade day and night.

    :return: DataFrame by date with the stock, its swing and the move since the last close at every full hour from 9:00,
        and the usual squared move of each hour
    """
    rows, squared = [], []
    for name, asset in ASSETS.items():
        if name == NASDAQ:
            continue
        candles = prices.bars(asset.coin, "1h", pd.Timestamp("2026-06-01", tz="UTC"))
        candles = candles[candles.index < pd.Timestamp.now("UTC").normalize()]
        swings, line = prices.swings(prices.daily(candles)), candles["close"]
        days = swings.index[1:]
        moves = {str(hour): [prices.move(line, market.window(day)[0], market.moment(day, hour)) for day in days]
                 for hour in range(9, 17)}
        ends = [prices.move(line, market.window(day)[0], market.closing(day)) for day in days]
        rows.append(pd.DataFrame({"stock": name, "swing": swings[days], "change": ends} | moves, days))
        early = line[line.index < SEASON.tz_localize("UTC")]
        early = (100 * np.log(early / early.shift())).dropna() ** 2 / swings[swings.index < SEASON].mean()
        squared.append(early.clip(upper=early.quantile(0.995)))
        time.sleep(5)
    each = pd.concat([one.groupby(forecast.hour(one.index - pd.Timedelta(hours=1))).mean() for one in squared], axis=1)
    each = each.mean(axis=1).reindex(range(25)).ffill()
    return pd.concat(rows), (each / each.loc[9:15].sum()).round(5).tolist()


def tones(desk, headlines, days):
    """
    Give every session the mean tone of its overnight stories.

    :param desk: the news desk
    :param headlines: DataFrame of headlines
    :param days: session dates
    :return: DataFrame by date with tone, 0 when there are too few stories, and stories
    """
    rows = []
    for day in days:
        each = desk.night(headlines, day).groupby("story")["tone"].mean()
        rows.append((each.mean() if len(each) >= forecast.FEWEST else 0.0, len(each)))
    return pd.DataFrame(rows, columns=["tone", "stories"], index=days)


def overnight(hourly, fear):
    """
    Measure how much the price moves in each hour, compared with a usual session.

    :param hourly: hourly price of the Nasdaq contract
    :param fear: VXN by date
    :return: list of squared moves, one per class of forecast.hour, where 9:00 to 16:00 adds up to 1
    """
    moves = 100 * np.log(hourly / hourly.shift()).dropna()
    days = moves.index.tz_convert(market.ZONE).tz_localize(None).normalize()
    squared = (moves / usual(fear, days.unique()).reindex(days).to_numpy()) ** 2
    each = squared.clip(upper=squared.quantile(0.995)).groupby(forecast.hour(moves.index - pd.Timedelta(hours=1))).mean()
    each = each.reindex(range(25)).ffill()
    return (each / each.loc[9:15].sum()).round(5).tolist()


def before_opening(hourly, days):
    """
    Measure the move from the last close until 9:00 in New York on the contract.

    :param hourly: hourly price of the contract
    :param days: session dates
    :return: Series in percent by date
    """
    return pd.Series([prices.move(hourly, *market.window(day)) for day in days], days)


def during(hourly, days):
    """
    Measure the move from the last close until every full hour of a session on the contract.

    :param hourly: hourly price of the contract
    :param days: session dates, short sessions are left out
    :return: DataFrame in percent by date, one column per hour in New York
    """
    days = [day for day in days if market.closing(day) == market.moment(day, 16)]
    rows = [[prices.move(hourly, market.window(day)[0], market.moment(day, hour)) for hour in range(9, 17)] for day in days]
    return pd.DataFrame(rows, days, [str(hour) for hour in range(9, 17)])


def stocks(tone):
    """
    Save the sessions of the stocks. Those of 2026 that were saved before are kept.

    :param tone: Tone
    """
    with RemoteZip(FNSPID + "Stock_price/full_history.zip") as files:
        past = companies(files).rename_axis("date").round(4)
    past.to_csv(COMPANY_PAST)
    company_news(tone, past.index.unique().sort_values()).round(4).to_csv(COMPANY_NEWS)
    new, hours = contracts()
    if COMPANY_RECENT.exists():
        saved = pd.read_csv(COMPANY_RECENT, index_col=[0, 1], parse_dates=["date"])
        new = saved.combine_first(new.rename_axis("date").set_index("stock", append=True)).reset_index("stock")
    new.rename_axis("date").sort_values(["stock", "date"]).round(4).to_csv(COMPANY_RECENT)
    if not COMPANY_HOURS.exists():
        COMPANY_HOURS.write_text(json.dumps(hours) + "\n")


def main():
    """
    Read all raw sources again and save what the evaluation needs: one row per session, no headlines.

    The price source drops old candles, so 2026 sessions that were saved before are kept.
    """
    desk, fear, close = Desk(), prices.official("VXNCLS"), prices.official("NASDAQ100")
    past, swings = fund()
    past, swings = past["2007":"2020-05"], swings["2006":"2020-05"]
    past.join(tones(desk, history(), past.index)).round(5).to_csv(PAST)
    start = pd.Timestamp("2026-06-01", tz="UTC")
    bars = prices.bars(ASSETS[NASDAQ].coin, "1h", start)
    hourly = bars["close"]
    new = prices.swings(prices.daily(bars[bars.index < pd.Timestamp.now("UTC").normalize()]))
    if SWINGS.exists():
        new = pd.read_csv(SWINGS, index_col=0, parse_dates=True)["swing"]["2026":].combine_first(new)
    pd.concat([swings, new]).rename_axis("date").round(4).to_csv(SWINGS)
    if not HOURS.exists():
        HOURS.write_text(json.dumps(overnight(hourly[hourly.index < SEASON.tz_localize("UTC")], fear)) + "\n")
    first = hourly.index[0].tz_localize(None).normalize() + pd.Timedelta(days=5)
    days = close[max(first, pd.Timestamp("2026-06-03")):].index
    new = pd.DataFrame({"gap": before_opening(hourly, days), "change": 100 * close.pct_change().reindex(days)})
    inside = during(hourly, days)
    if DURING.exists():
        inside = pd.read_csv(DURING, index_col=0, parse_dates=True).combine_first(inside)
    inside.rename_axis("date").round(5).to_csv(DURING)
    if RECENT.exists():
        new = pd.read_csv(RECENT, index_col=0, parse_dates=True)[["gap", "change"]].combine_first(new)
    headlines = news.archive()
    headlines = headlines[headlines["title"].str.contains(ASSETS[NASDAQ].about)]
    new = new.join(tones(desk, headlines, new.index[new.index >= SEASON]))
    new.rename_axis("date").round(5).to_csv(RECENT)
    stocks(desk.tone)


if __name__ == "__main__":
    main()
