"""Learn one rule for all stocks from 2005 to 2023, then test it year by year and on the live contracts of 2026."""

import json

import numpy as np
import pandas as pd

import evaluate
from evaluate import DATA, KNOWN
from heft import forecast, market, prices

COMPANIES = (
    "AAPL AMD AMZN AVGO BA BAC CAT COST DIS FB GE GOOGL GS IBM INTC JPM KO LLY MSFT MU NFLX NVDA ORCL PFE TSLA TSM WMT XOM"
).split()
COMPANY_PAST, COMPANY_RECENT = DATA / "stocks_past.csv.gz", DATA / "stocks_2026.csv"
COMPANY_HOURS, COMPANY_NEWS = DATA / "stocks_hours.json", DATA / "stocks_news.csv.gz"
OUT = evaluate.OUT.parent / "stocks.json"
HOURS = range(10, 16)


def load(path, fear, hours):
    """
    Read saved sessions of stocks and add what was known before the opening.

    :param path: file written by rebuild.py
    :param fear: volatility index VXN by date
    :param hours: usual squared move of each hour
    :return: DataFrame by date with one row for each stock, part is the length of a session compared with a usual one
    """
    rows = []
    for _, df in pd.read_csv(path, index_col=0, parse_dates=True).groupby("stock"):
        if "rest" not in df:
            df["gap"], df["rest"] = df["9"], df["change"] - df["9"]
        df["recent"] = np.sqrt(df["swing"].ewm(span=20).mean()).shift()
        df = df.join(forecast.facts(df["swing"], fear, df.index)).iloc[22:]
        rows.append(df.assign(jump=forecast.jump(df["gap"], df["month"]), told=False, tone=0.0))
    df = pd.concat(rows).dropna(subset=KNOWN).sort_index(kind="stable")
    days = df.index.unique()
    parts = [forecast.width(market.window(day)[1], [market.closing(day)], {"hours": hours})[0] for day in days]
    return df.assign(part=pd.Series(parts, days).reindex(df.index))


def compare(train, test, rule):
    """
    Forecast stocks with the learned rule and with four simpler ones that learned from the same sessions.

    :param train: earlier sessions
    :param test: sessions to forecast
    :param rule: learned rule
    :return: DataFrame with the parts inside and penalty, one column for each forecast, and about, the stock and its moves
    """
    def score(low, high):
        miss = (low - test["rest"]).clip(lower=0) + (test["rest"] - high).clip(lower=0)
        return miss == 0, high - low + 10 * miss

    spread = forecast.usual(test[KNOWN], rule) * test["part"]
    low, *_, high = forecast.edges(0, 1, rule)
    scores = {"Heft": score(low * spread, high * spread)}
    grows = np.polyfit(train["jump"], np.log(train["swing"]) / 2 - np.log(train["recent"]), 1)[0]
    for name, size in {
        "recent price swings": lambda df: df["recent"],
        "recent price swings and the overnight move": lambda df: df["recent"] * np.exp(grows * df["jump"]),
        "volatility index, scaled": lambda df: np.exp(df["fear"] / 2),
        "same range every day": lambda df: df["rest"] * 0 + 1,
    }.items():
        low, high = (train["rest"] / size(train) / train["part"]).quantile([0.1, 0.9])
        scores[name] = score(low * size(test) * test["part"], high * size(test) * test["part"])
    inside = pd.DataFrame({name: one[0] for name, one in scores.items()})
    penalty = pd.DataFrame({name: one[1] for name, one in scores.items()})
    about = test[["stock", "gap", "rest"]].assign(size=np.sqrt(np.expm1(test["jump"])), expected=spread)
    return pd.concat({"inside": inside, "penalty": penalty, "about": about}, axis=1)


def interval(values, rng):
    """
    Estimate how sure a mean is. Stocks move together, so whole days are drawn again and again.

    :param values: Series by date with one number for each stock
    :param rng: random generator
    :return: list with the mean and its 95% interval
    """
    days = values.astype(float).groupby(level=0).agg(["sum", "size"]).to_numpy()
    draws = days[rng.integers(len(days), size=(1000, len(days)))].sum(axis=1)
    return np.round([values.mean(), *np.quantile(draws[:, 0] / draws[:, 1], [0.025, 0.975])], 4).tolist()


def summary(scores):
    """
    Sum up a comparison.

    :param scores: result of :func:`compare`
    :return: dict
    """
    about, ours = scores["about"], scores["penalty"]["Heft"]
    rng, out = np.random.default_rng(0), {"stock days": len(about), "stocks": int(about["stock"].nunique())}
    for name in scores["penalty"]:
        out[name] = {part: interval(scores[part][name], rng) for part in ("inside", "penalty")}
        if name != "Heft":
            out[name]["penalty saved by Heft"] = interval(scores["penalty"][name] - ours, rng)
    each = scores["penalty"].groupby(about["stock"]).mean()
    others = [name for name in each if name != "Heft"]
    out["stocks where Heft has a lower penalty"] = {name: int((each["Heft"] < each[name]).sum()) for name in others}
    out["inside by year"] = scores["inside"]["Heft"].groupby(scores.index.year).mean().round(3).to_dict()
    out["inside by stock"] = scores["inside"]["Heft"].groupby(about["stock"]).mean().round(3).to_dict()
    bins = pd.cut(about["size"], [-1, 1, 2, 3, np.inf], labels=["below 1", "1 to 2", "2 to 3", "above 3"])
    out["by size of the overnight move, 1 is a usual day"] = {
        str(name): {"stock days": len(part), "inside": interval(part["inside"]["Heft"], rng)}
        for name, part in scores.groupby(bins, observed=True)
    }
    fell = about[(about["size"] > 1) & (about["gap"] < 0)]
    out["fell further after a large fall overnight"] = interval(fell["rest"] < 0, rng)
    large = about["gap"].abs() > 3
    out["overnight moves above 3 percent by stock"] = large.groupby(about["stock"]).mean().round(4).to_dict()
    tenth = about.groupby(pd.qcut(about["expected"], 10, labels=range(1, 11)), observed=True)
    out["swing in ten groups from calm to wild"] = {
        "expected": np.sqrt(tenth["expected"].apply(lambda one: (one**2).mean())).round(3).tolist(),
        "real": tenth["rest"].std().round(3).tolist(),
    }
    return out


def during(df, rule):
    """
    Test the range that narrows during a session, at every full hour from 10:00 to 15:00.

    How much stocks move in each hour is learned from the other months.

    :param df: sessions of 2026 with the move at every full hour
    :param rule: learned rule
    :return: dict of scores by hour
    """
    df, rng, out = df.dropna(subset=["16"]), np.random.default_rng(0), {}
    df = df[(df["change"] - df["16"]).abs() < 1e-3]  # without short sessions
    day, moves = forecast.usual(df[KNOWN], rule), df[[str(hour) for hour in range(9, 17)]]
    steps = (moves.diff(axis=1).iloc[:, 1:].div(day, axis=0) ** 2).set_axis(range(9, 16), axis=1)
    left = pd.DataFrame(index=range(len(df)), columns=range(9, 16), dtype=float)
    for month in set(df.index.month):
        own = df.index.month == month
        each = steps[~own].clip(upper=steps[~own].stack().quantile(0.995)).mean()
        left.loc[own] = (each[::-1].cumsum()[::-1] / each.sum()).to_numpy()
    low, *_, high = forecast.edges(0, 1, rule)
    for hour in HOURS:
        rest, out[f"{hour}:00"] = df["change"] - moves[str(hour)], {}
        for name, share in {"Heft": left[hour].to_numpy() + forecast.NOISE**2, "shrinking evenly": (16 - hour) / 7}.items():
            size = day * np.sqrt(share)
            miss = (low * size - rest).clip(lower=0) + (rest - high * size).clip(lower=0)
            penalty = (high - low) * size + 10 * miss
            out[f"{hour}:00"][name] = {"inside": interval(miss == 0, rng), "penalty": interval(penalty, rng)}
    return out | {"stock days": len(df)}


def together(past, recent, rule):
    """
    Learn how much stocks move together, and test the range of a whole portfolio with it.

    One number for all pairs is enough: with a correlation r, the ranges a of the single stocks add up to
    the square root of r * sum(a)^2 + (1 - r) * sum(a^2).

    :param past: sessions until 2023
    :param recent: sessions of 2026
    :param rule: learned rule
    :return: dict with the correlation and the part of closes inside for random portfolios of each size
    """
    def table(df):
        size = forecast.usual(df[KNOWN], rule) * df["part"]
        df = pd.DataFrame({"date": df.index, "stock": df["stock"], "rest": df["rest"], "size": size})
        return df.pivot(index="date", columns="stock")

    old, new = table(past[past.index.year >= 2010]), table(recent)
    pairs = (old["rest"] / old["size"]).clip(-4, 4).corr().to_numpy()
    share = round(float(pairs[np.triu_indices(len(pairs), 1)].mean()), 2)
    rng, (low, *_, high) = np.random.default_rng(0), forecast.edges(0, 1, rule)
    out = {"correlation": share}
    for name, df in {"2010 to 2023": old, "2026": new}.items():
        out[name] = {}
        for count in (2, 3, 5, 8):
            inside, added = [], []
            for _ in range(200):
                own, parts = rng.choice(df["rest"].columns, count, replace=False), rng.dirichlet(np.full(count, 2))
                rest, size = (df[name][own].dropna() * parts for name in ("rest", "size"))
                move, size = rest.sum(axis=1), size.loc[rest.index]
                whole = size.sum(axis=1)
                width = np.sqrt(share * whole**2 + (1 - share) * (size**2).sum(axis=1))
                inside.append(move.between(low * width, high * width).mean())
                added.append(move.between(low * whole, high * whole).mean())
            out[name][count] = {"inside": round(np.mean(inside), 3), "ranges simply added": round(np.mean(added), 3)}
    return out


def chances(recent, rule):
    """
    Compare the promised chance of a close above a price with how often it happened in 2026.

    :param recent: sessions of 2026
    :param rule: learned rule
    :return: dict with the real part of days for each promised chance in percent
    """
    moves = recent["rest"] / (forecast.usual(recent[KNOWN], rule) * recent["part"])
    levels = {chance: np.interp(1 - chance / 100, rule["levels"], rule["shape"]) for chance in range(90, 0, -10)}
    return {chance: round(100 * float((moves > level).mean()), 1) for chance, level in levels.items()}


def news(past, hours):
    """
    Test whether headlines about a company, published by the day before, improve its forecast.

    :param past: sessions until 2023
    :param hours: usual squared move of each hour
    :return: dict with the change of the penalty when the tone moves the range, or when many headlines widen it
    """
    told = pd.read_csv(COMPANY_NEWS, parse_dates=["date"]).set_index(["date", "stock"])
    df = past.drop(columns=["tone", "told"]).set_index("stock", append=True).join(told).reset_index("stock")
    df = df[:told.index[-1][0]].assign(told=lambda df: df["tone"].notna()).fillna({"tone": 0.0, "headlines": 0})
    moved, wider = [], []
    for year in range(2012, 2021):
        train, test = df[df.index.year < year], df[(df.index.year == year) & df["told"]]
        rule = evaluate.learn(train, hours)
        plain = compare(train, test, rule)["penalty"]["Heft"]
        shifted = test.assign(rest=test["rest"] - rule["news"] * test["tone"])
        moved.append(compare(train, shifted, rule)["penalty"]["Heft"] - plain)
        larger = np.log(train["swing"]) / 2 - np.log(forecast.usual(train[KNOWN], rule))
        busy = np.polyfit(np.log1p(train["headlines"]), larger, 1)[0]
        weights = [rule["weights"][0] - busy * np.log1p(train["headlines"]).mean(), *rule["weights"][1:]]
        size = np.exp(busy * np.log1p(test["headlines"]))
        scaled = compare(train, test.assign(rest=test["rest"] / size), rule | {"weights": weights})["penalty"]["Heft"] * size
        wider.append(scaled - plain)
    rng = np.random.default_rng(0)
    return {
        "stock days with news": int(df["told"].sum()), "tested": sum(map(len, moved)),
        "change of the penalty, tone moves the range": interval(pd.concat(moved), rng),
        "change of the penalty, more headlines widen it": interval(pd.concat(wider), rng),
    }


def example(df, rule, stock="NVDA", day="2026-11-23"):
    """
    Show one finished session: the range written down at 9:00 and what happened.

    :param df: sessions of 2026
    :param rule: learned rule
    :param stock: ticker
    :param day: session date
    :return: dict with moves since the last close in percent
    """
    row = df[(df["stock"] == stock) & (df.index == day)]
    spread = forecast.usual(row[KNOWN], rule) * row["part"]
    low, *_, high = forecast.edges(row["gap"].item(), spread.item(), rule)
    return {
        "stock": stock, "day": day, "low": round(low, 2), "high": round(high, 2), "close": row["change"].item(),
        "hours": {f"{hour}:00": row[str(hour)].item() for hour in range(9, 17)},
    }


def main():
    """Learn the rule, test it and save both."""
    hours, fear = json.loads(COMPANY_HOURS.read_text()), prices.official("VXNCLS")
    past, recent = load(COMPANY_PAST, fear, hours), load(COMPANY_RECENT, fear, hours)
    tests = []
    for year in range(2010, 2024):
        train, test = past[past.index.year < year], past[past.index.year == year]
        tests.append(compare(train, test, evaluate.learn(train, hours)))
    rule = evaluate.learn(past, hours)
    res = {
        "2010 to 2023": summary(pd.concat(tests)), "2026": summary(compare(past, recent, rule)),
        "during the session, 2026": during(recent, rule), "portfolio": together(past, recent, rule),
        "chances, 2026": chances(recent, rule), "news": news(past, hours),
        "example": example(recent, rule),
        "sessions from": f"{recent.index[0]:%Y-%m-%d}", "sessions until": f"{recent.index[-1]:%Y-%m-%d}",
    }
    forecast.STOCKS.write_text(json.dumps(rule) + "\n")
    OUT.write_text(json.dumps(res, indent=2) + "\n")
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
