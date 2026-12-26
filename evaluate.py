"""Learn the forecast from 2007 to 2020, then test it year by year and on 2026."""

import io
import json
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
from remotezip import RemoteZip
from sklearn.metrics import brier_score_loss, roc_auc_score

from heft import forecast, market, news, prices
from heft.desk import Desk

FNSPID = "https://huggingface.co/datasets/Zihan1004/FNSPID/resolve/main/"
HISTORY = FNSPID + "Stock_news/All_external.csv"
SIZE, PARTS, CHUNK = 5_731_397_037, 72, 8_000_000
ROW = re.compile(r'\n(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)(?: UTC)?,("(?:[^"]|"")*"|[^,\n]*),')
OUT = Path("figures/results.json")
SEASON = "2026-11-10"  # the news archive is complete from here on
LAST = "2026-12-24"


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
        df = df[df["title"].str.contains(news.MARKET, case=False) & df["title"].str.len().between(20, 200)]
        df["time"] = pd.to_datetime(df["time"])
        df = df[(df["time"] > "2007") & (df["time"] != df["time"].dt.normalize())]
        df["time"] = df["time"].dt.tz_localize(market.ZONE, ambiguous=True, nonexistent="shift_forward")
        df.assign(source="", url="", time=df["time"].dt.tz_convert("UTC")).sort_values("time").to_parquet(path)
    return pd.read_parquet(path)


def fund():
    """
    Load daily opening and closing prices of QQQ, the fund that follows the Nasdaq 100.

    The opening stands in for the price before the session, which nobody recorded for free back then.

    :return: DataFrame by date with gap, the move until the opening, and rest, the move after it, in percent
    """
    path = news.CACHE / "fund.csv"
    if not path.exists():
        with RemoteZip(FNSPID + "Stock_price/full_history.zip") as files:
            path.write_bytes(files.read("full_history/QQQ.csv"))
    df = pd.read_csv(io.BytesIO(path.read_bytes()), index_col="date", parse_dates=True).sort_index()
    return pd.DataFrame({
        "gap": 100 * (df["open"] / df["close"].shift() - 1), "rest": 100 * (df["close"] / df["open"] - 1),
        "change": 100 * (df["close"] / df["close"].shift() - 1),
    }).dropna()


def tones(desk, headlines, days, name):
    """
    Give every session the mean tone of its overnight stories.

    :param desk: the news desk
    :param headlines: DataFrame of headlines
    :param days: session dates
    :param name: name of the local copy, because judging the history takes minutes
    :return: DataFrame by date with tone and stories
    """
    path = news.CACHE / f"{name}.parquet"
    if not path.exists():
        rows = []
        for day in days:
            each = desk.night(headlines, day).groupby("story")["tone"].mean()
            rows.append((day, each.mean() if len(each) >= forecast.FEWEST else 0.0, len(each)))
        pd.DataFrame(rows, columns=["day", "tone", "stories"]).set_index("day").to_parquet(path)
    return pd.read_parquet(path)


def usual(fear, days):
    """
    Turn the volatility index into the usual daily move, known on the evening before.

    :param fear: VXN by date
    :param days: session dates
    :return: Series in percent
    """
    return (fear.reindex(fear.index.union(days)).shift().ffill() / np.sqrt(252)).reindex(days)


def learn(df, hours):
    """
    Learn how strongly news counts and how far closes scatter around the forecast.

    :param df: past sessions with tone, stories, rest and usual
    :param hours: usual squared move of each hour
    :return: rule for heft.forecast
    """
    told = df[df["stories"] >= forecast.FEWEST]
    effect = float(np.polyfit(told["tone"], told["rest"], 1)[0])
    levels = np.linspace(0.01, 0.99, 99)
    shape = ((df["rest"] - effect * df["tone"]) / df["usual"]).quantile(levels)
    return {"news": round(effect, 4), "hours": hours, "levels": levels.round(2).tolist(), "shape": shape.round(4).tolist()}


def overnight(hourly, fear):
    """
    Measure how much the price moves in each hour, compared with a usual session.

    :param hourly: hourly price of the Nasdaq contract
    :param fear: VXN by date
    :return: list of squared moves, one per class of forecast.hour, where 9:00 to 16:00 adds up to 1
    """
    moves = 100 * np.log(hourly / hourly.shift()).dropna()
    days = moves.index.tz_convert(market.ZONE).tz_localize(None).normalize()
    size = usual(fear, days.unique()).reindex(days).to_numpy()
    squared = (moves / size) ** 2
    each = squared.clip(upper=squared.quantile(0.995)).groupby(forecast.hour(moves.index - pd.Timedelta(hours=1))).mean()
    each = each.reindex(range(25)).ffill()
    return (each / each.loc[9:15].sum()).round(5).tolist()


def apply(df, rule, use=1):
    """
    Forecast sessions with a learned rule.

    :param df: sessions with gap, tone and usual
    :param rule: learned rule
    :param use: 0 to leave the news out
    :return: tuple of chances of a higher close and the edges of the ranges
    """
    middle = df["gap"] + use * rule["news"] * df["tone"].where(df["stories"] >= forecast.FEWEST, 0)
    pairs = list(zip(middle, df["usual"], strict=True))
    return np.array([forecast.chance(*one, rule) for one in pairs]), np.array([forecast.edges(*one, rule) for one in pairs])


def score(df, chance, edges, seed=0):
    """
    Judge forecasts against what happened.

    :param df: sessions with change
    :param chance: forecast chances of a higher close
    :param edges: forecast ranges
    :param seed: random seed of the bootstrap
    :return: dict of scores
    """
    rose, change = (df["change"] > 0).to_numpy(), df["change"].to_numpy()
    rng = np.random.default_rng(seed)
    draws = [rng.integers(len(rose), size=len(rose)) for _ in range(2000)]
    right = (chance > 0.5) == rose
    between = lambda low, high: round(float(((edges[:, low] <= change) & (change <= edges[:, high])).mean()), 3)
    return {
        "sessions": len(rose), "right": round(float(right.mean()), 3),
        "right interval": np.quantile([right[i].mean() for i in draws], [0.025, 0.975]).round(3).tolist(),
        "always up right": round(float(rose.mean()), 3),
        "AUC": round(float(roc_auc_score(rose, chance)), 3),
        "Brier": round(float(brier_score_loss(rose, chance)), 4),
        "Brier of always the usual chance": round(float(brier_score_loss(rose, np.full(len(rose), rose.mean()))), 4),
        "closes in the 5 of 10 range": between(1, 3), "closes in the 8 of 10 range": between(0, 4),
        "mean width of the 8 of 10 range": round(float((edges[:, 4] - edges[:, 0]).mean()), 2),
    }


def before_opening(hourly, close, days):
    """
    Measure the move from the last close until 9:00 in New York on the contract.

    :param hourly: hourly price of the contract
    :param close: official close of the Nasdaq 100
    :param days: session dates
    :return: DataFrame by date with gap and change in percent
    """
    rows = []
    for day in days:
        start, end = market.window(day)
        rows.append((day, 100 * (prices.at(hourly, end) / prices.at(hourly, start) - 1)))
    df = pd.DataFrame(rows, columns=["day", "gap"]).set_index("day")
    return df.assign(change=(100 * close.pct_change()).reindex(df.index)).dropna()


def main():
    """Learn the rule, test it and save both."""
    desk, close, fear = Desk(), prices.official("NASDAQ100"), prices.official("VXNCLS")
    hourly = prices.candles(prices.NASDAQ, "1h", pd.Timestamp("2026-06-01", tz="UTC"))
    hours = overnight(hourly[:SEASON], fear)

    past = fund()["2007":"2020-05"]
    past = past.join(tones(desk, history(), past.index, "tones"))
    past["usual"] = usual(fear, past.index)
    rule = learn(past, hours)
    tests = []
    for year in range(2010, 2021):
        yearly, test = learn(past[past.index.year < year], hours), past[past.index.year == year]
        tests.append((test, apply(test, yearly), apply(test, yearly, use=0)))
    tested = pd.concat([test for test, _, _ in tests])
    told = (tested["stories"] >= forecast.FEWEST).to_numpy()
    full, plain = ([np.concatenate([one[k][i] for one in tests]) for i in (0, 1)] for k in (1, 2))

    days = close["2026-06-03":LAST].index
    recent = before_opening(hourly, close, days).assign(tone=0.0, stories=0)
    recent["usual"] = usual(fear, recent.index)
    season = recent[SEASON:].drop(columns=["tone", "stories"])
    season = season.join(tones(desk, news.archive(), season.index, "season"))

    res = {
        "2010 to 2020, year by year": {
            "price and news": score(tested[told], full[0][told], full[1][told]),
            "price only": score(tested[told], plain[0][told], plain[1][told]),
        },
        "June to December 2026, price only": score(recent, *apply(recent, rule)),
        "10 November to 24 December 2026": {
            "price and news": score(season, *apply(season, rule)), "price only": score(season, *apply(season, rule, use=0)),
        },
        "usual shift by news in percent": round(float((rule["news"] * season["tone"]).abs().mean()), 3),
    }
    (news.CACHE / "record.json").unlink(missing_ok=True)
    forecast.RULE.write_text(json.dumps(rule) + "\n")
    OUT.write_text(json.dumps(res, indent=2) + "\n")
    print(json.dumps(res | {"news": rule["news"], "hours": hours}, indent=1))


if __name__ == "__main__":
    main()
