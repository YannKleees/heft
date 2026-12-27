"""Learn the forecast from 2007 to 2020, then test it year by year and on 2026.

``python evaluate.py`` works from the saved sessions in ``data``. Add ``--rebuild`` to read all raw sources again.
"""

import io
import json
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
from remotezip import RemoteZip

from heft import forecast, market, news, prices
from heft.desk import Desk

FNSPID = "https://huggingface.co/datasets/Zihan1004/FNSPID/resolve/main/"
HISTORY = FNSPID + "Stock_news/All_external.csv"
SIZE, PARTS, CHUNK = 5_731_397_037, 72, 8_000_000
ROW = re.compile(r'\n(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)(?: UTC)?,("(?:[^"]|"")*"|[^,\n]*),')
OUT = Path("figures/results.json")
SEASON = "2026-11-10"  # the news archive is complete from here on
DATA = Path("data")
PAST, RECENT, HOURS = DATA / "past.csv", DATA / "recent.csv", DATA / "hours.json"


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
    windows = [market.window(day) for day in days]
    return pd.Series([100 * (prices.at(hourly, end) / prices.at(hourly, start) - 1) for start, end in windows], days)


def rebuild():
    """
    Read all raw sources again and save what the evaluation needs: one row per session, no headlines.

    The price source drops old candles, so 2026 sessions that were saved before are kept.
    """
    desk, fear, close = Desk(), prices.official("VXNCLS"), prices.official("NASDAQ100")
    past = fund()["2007":"2020-05"]
    past.join(tones(desk, history(), past.index)).round(5).to_csv(PAST)
    start = pd.Timestamp("2026-06-01", tz="UTC")
    hourly = prices.candles(prices.NASDAQ, "1h", start)
    if not HOURS.exists():
        HOURS.write_text(json.dumps(overnight(hourly[:SEASON], fear)) + "\n")
    first = hourly.index[0].tz_localize(None).normalize() + pd.Timedelta(days=5)
    days = close[max(first, pd.Timestamp("2026-06-03")):].index
    new = pd.DataFrame({"gap": before_opening(hourly, days), "change": 100 * close.pct_change().reindex(days)})
    new = new.join(tones(desk, news.archive(), days[days >= SEASON]))
    if RECENT.exists():
        new = pd.read_csv(RECENT, index_col=0, parse_dates=True).combine_first(new)
    new.rename_axis("date").round(5).to_csv(RECENT)


def usual(fear, days):
    """
    Turn the volatility index into the usual daily move.

    FRED publishes the value of a session only on the next morning after 9:00, so the one before it is used.

    :param fear: VXN by date
    :param days: session dates
    :return: Series in percent
    """
    return (fear.reindex(fear.index.union(days)).ffill().shift(2) / np.sqrt(252)).reindex(days)


def load(path, fear, close, hours):
    """
    Read saved sessions and add how far prices usually move from 9:00 until the close.

    :param path: file written by :func:`rebuild`
    :param fear: VXN by date
    :param close: official close of the Nasdaq 100
    :param hours: usual squared move of each hour
    :return: DataFrame by date
    """
    df = pd.read_csv(path, index_col=0, parse_dates=True)
    if "rest" not in df:
        df["rest"] = df["change"] - df["gap"]
    df["day"] = usual(fear, df.index)
    df["swings"] = np.sqrt(((100 * close.pct_change()) ** 2).ewm(span=20).mean()).shift().reindex(df.index)
    ends = [(market.window(day)[1], market.closing(day)) for day in df.index]
    df["usual"] = df["day"] * [forecast.width(start, [end], {"hours": hours})[0] for start, end in ends]
    df["told"] = df["stories"].fillna(0) >= forecast.FEWEST
    df["tone"] = df["tone"].where(df["told"], 0)
    return df


def learn(df, hours):
    """
    Learn how strongly news counts and how far closes scatter around the forecast.

    :param df: past sessions
    :param hours: usual squared move of each hour
    :return: rule for heft.forecast
    """
    effect = float(np.polyfit(df["tone"][df["told"]], df["rest"][df["told"]], 1)[0])
    levels = np.linspace(0.01, 0.99, 99)
    shape = ((df["rest"] - effect * df["tone"]) / df["usual"]).quantile(levels)
    return {"news": round(effect, 4), "hours": hours, "levels": levels.round(2).tolist(), "shape": shape.round(4).tolist()}


def apply(df, rule, use=1):
    """
    Forecast sessions with a learned rule.

    :param df: sessions
    :param rule: learned rule
    :param use: 0 to leave the news out
    :return: DataFrame by date with the chance of a higher close and the edges of the range, low and high
    """
    middle = df["gap"] + use * rule["news"] * df["tone"]
    pairs = list(zip(middle, df["usual"], strict=True))
    edges = np.array([forecast.edges(*one, rule) for one in pairs])
    return pd.DataFrame({
        "chance": [forecast.chance(*one, rule) for one in pairs], "low": edges[:, 0], "high": edges[:, 4],
        "inner low": edges[:, 1], "inner high": edges[:, 3],
    }, df.index)


def interval(values, rng):
    """
    Estimate how sure a mean is by drawing sessions again and again.

    :param values: one number per session
    :param rng: random generator
    :return: list with the mean and its 95% interval
    """
    values = np.asarray(values, float)
    means = [values[rng.integers(len(values), size=len(values))].mean() for _ in range(4000)]
    return np.round([values.mean(), *np.quantile(means, [0.025, 0.975])], 4).tolist()


def direction(df, said):
    """
    Compare the forecast direction with two simple rules.

    :param df: sessions
    :param said: result of :func:`apply`
    :return: dict of scores
    """
    rng, rose = np.random.default_rng(0), df["change"] > 0
    return {
        "sessions": len(df), "right": interval((said["chance"] > 0.5) == rose, rng),
        "right, same as the overnight move": interval((df["gap"] > 0) == rose, rng),
        "right, always up": interval(rose, rng), "Brier": interval((said["chance"] - rose) ** 2, rng),
    }


def simple(train, test):
    """
    Make three simple 8 of 10 ranges around the price at 9:00.

    :param train: earlier sessions
    :param test: sessions to forecast
    :return: dict of DataFrames with low and high
    """
    same = train["rest"].quantile([0.1, 0.9]).to_numpy()
    swings = (train["rest"] / train["swings"]).quantile([0.1, 0.9]).to_numpy()
    parts = {
        "volatility index as it is": np.outer(test["day"], [-1.2816, 1.2816]),
        "same range every day": np.outer(np.ones(len(test)), same),
        "recent price swings": np.outer(test["swings"], swings),
    }
    return {name: pd.DataFrame(part + test[["gap"]].to_numpy(), test.index, ["low", "high"]) for name, part in parts.items()}


def ranges(df, said, others):
    """
    Compare the 8 of 10 range with simple ones.

    The penalty is the width of the range plus ten times the distance of every close outside it (Winkler score).

    :param df: sessions
    :param said: result of :func:`apply`
    :param others: result of :func:`simple`
    :return: dict of scores
    """
    rng, change = np.random.default_rng(0), df["change"]
    out, penalties = {}, {}
    for name, one in ({"Heft": said} | others).items():
        miss = (one["low"] - change).clip(lower=0) + (change - one["high"]).clip(lower=0)
        penalties[name] = one["high"] - one["low"] + 10 * miss
        out[name] = {
            "inside": interval(miss == 0, rng), "width": round(float((one["high"] - one["low"]).mean()), 3),
            "penalty": interval(penalties[name], rng),
        }
        if name != "Heft":
            out[name]["penalty saved by Heft"] = interval(penalties[name] - penalties["Heft"], rng)
    out["Heft"]["inside the 5 of 10 range"] = interval(change.between(said["inner low"], said["inner high"]), rng)
    return out


def main():
    """Learn the rule, test it and save both."""
    hours = json.loads(HOURS.read_text())
    fear, close = prices.official("VXNCLS"), prices.official("NASDAQ100")
    past, recent = (load(path, fear, close, hours) for path in (PAST, RECENT))
    rule, rng = learn(past, hours), np.random.default_rng(0)

    full, plain, others = [], [], []
    for year in range(2010, 2021):
        train, test = past[past.index.year < year], past[past.index.year == year]
        yearly = learn(train, hours)
        full.append(apply(test, yearly))
        plain.append(apply(test, yearly, use=0))
        others.append(simple(train, test))
    full, plain = pd.concat(full), pd.concat(plain)
    others = {name: pd.concat([one[name] for one in others]) for name in others[0]}
    old = past.loc[full.index]
    now = apply(recent, rule)
    season = recent[recent["told"]]

    def effect(df, use, leave):
        rose = df["change"] > 0
        return interval((use["chance"] - rose) ** 2 - (leave["chance"] - rose) ** 2, rng)

    told = old["told"]
    res = {
        "range": {
            "2010 to 2020": ranges(old, full, others) | {"sessions": len(old)},
            "2026": ranges(recent, now, simple(past, recent)) | {"sessions": len(recent)},
        },
        "direction": {"2010 to 2020": direction(old, full), "2026": direction(recent, now)},
        "change of the Brier score by news, below 0 is better": {
            "2010 to 2020": {"sessions": int(told.sum()), "change": effect(old[told], full[told], plain[told])},
            "2026": {"sessions": len(season), "change": effect(season, now.loc[season.index], apply(season, rule, use=0))},
        },
        "sessions from": f"{recent.index[0]:%Y-%m-%d}", "sessions until": f"{recent.index[-1]:%Y-%m-%d}",
    }
    forecast.RULE.write_text(json.dumps(rule) + "\n")
    OUT.write_text(json.dumps(res, indent=2) + "\n")
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    if "--rebuild" in sys.argv:
        rebuild()
    main()
