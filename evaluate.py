"""Learn the forecast from 2007 to 2020, then test it year by year and on 2026.

It works from the saved sessions in ``data``. ``python rebuild.py`` makes them from the raw sources.
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd

from heft import forecast, market, prices

OUT = Path("figures/results.json")
DATA = Path("data")
PAST, RECENT, HOURS = DATA / "past.csv", DATA / "recent.csv", DATA / "hours.json"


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

    :param path: file written by rebuild.py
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
    main()
