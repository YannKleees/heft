"""Learn the forecast from 2007 to 2020, then test it year by year and on 2026.

It works from the saved sessions in ``data``. ``python rebuild.py`` makes them from the raw sources.
"""

import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

from heft import forecast, market, prices

OUT = Path("figures/results.json")
DATA = Path("data")
PAST, RECENT, HOURS = DATA / "past.csv", DATA / "recent.csv", DATA / "hours.json"
DURING, SWINGS = DATA / "during.csv", DATA / "swings.csv"
KNOWN = ["day", "week", "month", "fear", "jump"]


def usual(fear, days):
    """
    Turn the volatility index into the usual daily move.

    FRED publishes the value of a session only on the next morning after 9:00, so the one before it is used.

    :param fear: VXN by date
    :param days: session dates
    :return: Series in percent
    """
    return (fear.reindex(fear.index.union(days)).ffill().shift(2) / np.sqrt(252)).reindex(days)


def load(path, swings, fear, close, hours):
    """
    Read saved sessions and add what was known at 9:00.

    :param path: file written by rebuild.py
    :param swings: swings of the sessions
    :param fear: VXN by date
    :param close: official close of the Nasdaq 100
    :param hours: usual squared move of each hour
    :return: DataFrame by date, part is the length of a session compared with a usual one
    """
    df = pd.read_csv(path, index_col=0, parse_dates=True)
    if "rest" not in df:
        df["rest"] = df["change"] - df["gap"]
    df["index"] = usual(fear, df.index)
    df["recent"] = np.sqrt(((100 * close.pct_change()) ** 2).ewm(span=20).mean()).shift().reindex(df.index)
    ends = [(market.window(day)[1], market.closing(day)) for day in df.index]
    df["part"] = [forecast.width(start, [end], {"hours": hours})[0] for start, end in ends]
    df["told"] = df["stories"].fillna(0) >= forecast.FEWEST
    df["tone"] = df["tone"].where(df["told"], 0)
    df = df.join(forecast.facts(swings, fear, df.index))
    df["jump"] = forecast.jump(df["gap"], df["month"])
    return df.dropna(subset=KNOWN).join(swings)


def learn(df, hours):
    """
    Learn the weights of the swings, how strongly news counts and how closes scatter around the forecast.

    :param df: past sessions
    :param hours: usual squared move of each hour
    :return: rule for heft.forecast
    """
    effect = float(np.polyfit(df["tone"][df["told"]], df["rest"][df["told"]], 1)[0]) if df["told"].any() else 0.0
    known = np.column_stack([np.ones(len(df)), df[KNOWN]])
    weights = np.linalg.lstsq(known, np.log(df["swing"]) / 2 - np.log(df["part"]), rcond=None)[0]
    left = (df["rest"] - effect * df["tone"]) / (np.exp(known @ weights) * df["part"])
    weights[0] += np.log(left.std())
    levels = np.linspace(0.01, 0.99, 99)
    shape = (left / left.std()).quantile(levels)
    return {
        "news": round(effect, 4), "weights": weights.round(4).tolist(), "hours": hours,
        "levels": levels.round(2).tolist(), "shape": shape.round(4).tolist(),
    }


def apply(df, rule, use=1):
    """
    Forecast sessions with a learned rule.

    :param df: sessions
    :param rule: learned rule
    :param use: 0 to leave the news out
    :return: DataFrame by date with the chance of a higher close and the edges of the range, low and high
    """
    middle = df["gap"] + use * rule["news"] * df["tone"]
    pairs = list(zip(middle, forecast.usual(df[KNOWN], rule) * df["part"], strict=True))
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
    Make four simple 8 of 10 ranges around the price at 9:00.

    :param train: earlier sessions
    :param test: sessions to forecast
    :return: dict of DataFrames with low and high
    """
    same = train["rest"].quantile([0.1, 0.9]).to_numpy()
    index = (train["rest"] / train["index"]).quantile([0.1, 0.9]).to_numpy()
    recent = (train["rest"] / train["recent"]).quantile([0.1, 0.9]).to_numpy()
    parts = {
        "volatility index as it is": np.outer(test["index"], [-1.2816, 1.2816]),
        "volatility index, scaled": np.outer(test["index"], index),
        "same range every day": np.outer(np.ones(len(test)), same),
        "recent price swings": np.outer(test["recent"], recent),
    }
    return {name: pd.DataFrame(part + test[["gap"]].to_numpy(), test.index, ["low", "high"]) for name, part in parts.items()}


def coverage(hits):
    """
    Test whether misses are as frequent as promised (Kupiec, 1995) and do not follow each other (Christoffersen, 1998).

    :param hits: Series that says for every session whether the close landed inside
    :return: dict with a p-value for each test, below 0.05 the range fails
    """
    missed = (~hits).to_numpy().astype(int)
    pairs = np.array([[np.sum((missed[:-1] == a) & (missed[1:] == b)) for b in (0, 1)] for a in (0, 1)])

    def fit(counts, share):
        return counts[0] * math.log(1 - share) + counts[1] * math.log(share)

    def value(gain):
        return round(math.erfc(math.sqrt(max(gain, 0))), 3)

    total, after = np.array([len(missed) - missed.sum(), missed.sum()]), pairs.sum(axis=0)
    split = sum(fit(row, row[1] / row.sum()) for row in pairs)
    return {
        "as frequent as promised": value(fit(total, total[1] / total.sum()) - fit(total, 0.2)),
        "independent": value(split - fit(after, after[1] / after.sum())),
    }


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


def updates(df, moves, rule):
    """
    Test the range that narrows during a session, at every full hour from 10:00 to 15:00.

    How much the price moves in each hour is learned from the other months, so no session helps to judge itself.

    :param df: sessions
    :param moves: move since the last close until every full hour
    :param rule: learned rule
    :return: dict of scores by hour, compared with the range of 9:00 and with one that shrinks evenly
    """
    df, out = df.loc[moves.index], {}
    day = forecast.usual(df[KNOWN], rule)
    steps = (moves.diff(axis=1).iloc[:, 1:].div(day, axis=0) ** 2).set_axis(range(9, 16), axis=1)
    left = pd.DataFrame(index=moves.index, columns=range(9, 16), dtype=float)
    for month in set(moves.index.month):
        own = moves.index.month == month
        usual_steps = steps[~own].clip(upper=steps[~own].stack().quantile(0.995)).mean()
        left.loc[own] = (usual_steps[::-1].cumsum()[::-1] / usual_steps.sum()).to_numpy()
    even = np.sqrt((16 - np.arange(9, 16)) / 7)

    def around(middle, spread):
        moves = np.outer(spread, forecast.edges(0, 1, rule)[[0, 1, 3, 4]]) + middle.to_numpy()[:, None]
        return pd.DataFrame(moves, df.index, ["low", "inner low", "inner high", "high"])

    morning = around(moves["9"], day)
    for hour in range(10, 16):
        price = moves[str(hour)]
        out[f"{hour}:00"] = ranges(df, around(price, day * np.sqrt(left[hour] + forecast.NOISE**2)), {
            "shrinking evenly": around(price, day * even[hour - 9]), "range of 9:00": morning,
        })
    return out


def main():
    """Learn the rule, test it and save both."""
    hours = json.loads(HOURS.read_text())
    fear, close = prices.official("VXNCLS"), prices.official("NASDAQ100")
    swings = pd.read_csv(SWINGS, index_col=0, parse_dates=True)["swing"]
    past = load(PAST, swings[:"2020"], fear, close, hours)
    recent = load(RECENT, swings["2026":], fear, close, hours)
    during = pd.read_csv(DURING, index_col=0, parse_dates=True)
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

    def covered(df, said):
        return coverage((said["low"] < df["change"]) & (df["change"] < said["high"]))

    told = old["told"]
    res = {
        "range": {
            "2010 to 2020": ranges(old, full, others) | {"sessions": len(old), "coverage tests": covered(old, full)},
            "2026": ranges(recent, now, simple(past, recent)) | {
                "sessions": len(recent), "coverage tests": covered(recent, now),
            },
        },
        "during the session, 2026": updates(recent, during, rule) | {"sessions": len(during)},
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
