"""Learn the forecast from old news, then test it year by year and on this season's sessions."""

import json
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import LinearRegression
from sklearn.metrics import brier_score_loss, roc_auc_score

from heft import market, news, scale

HISTORY = "https://huggingface.co/datasets/Zihan1004/FNSPID/resolve/main/Stock_news/All_external.csv"
SIZE, PARTS, CHUNK = 5_731_397_037, 72, 8_000_000
ROW = re.compile(r'\n(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)(?: UTC)?,("(?:[^"]|"")*"|[^,\n]*),')
OUT = Path("figures/results.json")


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


def table(heft, headlines, results):
    """
    Weigh every session that has news before the opening.

    :param heft: the scale
    :param headlines: DataFrame of headlines
    :param results: Series of daily Nasdaq changes in percent
    :return: DataFrame by session with the mean tone, the word list tone, stories and the result
    """
    out = []
    for day, change in results.items():
        seen, _ = heft.session(headlines, day)
        tones = seen.groupby("story")["tone"].mean()
        if len(tones) >= scale.FEWEST:
            found = [scale.words(title) for title in seen["title"]]
            out.append((day, tones.mean(), np.mean([bool(u) - bool(d) for u, d in found]), len(tones), change))
    return pd.DataFrame(out, columns=["day", "tone", "words", "stories", "change"]).set_index("day")


def fit(df):
    """
    Fit the straight line from the mean tone to the chance of a rise.

    :param df: result of :func:`table`
    :return: dict with base and slope
    """
    line = LinearRegression().fit(df[["tone"]], df["change"] > 0)
    return {"base": round(float(line.intercept_), 4), "slope": round(float(line.coef_[0]), 4)}


def chances(df, rule):
    """
    Apply a rule to many sessions.

    :param df: result of :func:`table`
    :param rule: dict with base and slope
    :return: array of chances
    """
    return (rule["base"] + rule["slope"] * df["tone"]).clip(0.05, 0.95).to_numpy()


def score(chance, always, rose, seed=0):
    """
    Compare forecasts with always naming the usual chance of a rise.

    :param chance: forecast chance of a rise per session
    :param always: chance of a rise known from earlier sessions
    :param rose: whether the Nasdaq rose
    :param seed: random seed of the bootstrap
    :return: dict of scores
    """
    rng = np.random.default_rng(seed)
    draws = [rng.integers(len(rose), size=len(rose)) for _ in range(2000)]
    right = (chance > 0.5) == rose
    return {
        "sessions": len(rose),
        "right": round(float(right.mean()), 3),
        "right interval": np.quantile([right[i].mean() for i in draws], [0.025, 0.975]).round(3).tolist(),
        "always up right": round(float(rose.mean()), 3),
        "AUC": round(float(roc_auc_score(rose, chance)), 3),
        "AUC interval": np.quantile(
            [roc_auc_score(rose[i], chance[i]) for i in draws if 0 < rose[i].mean() < 1], [0.025, 0.975]
        ).round(3).tolist(),
        "Brier": round(float(brier_score_loss(rose, chance)), 4),
        "Brier of always the usual chance": round(float(brier_score_loss(rose, always)), 4),
    }


def main():
    """Learn the rule, test it and save both."""
    heft, results = scale.Scale(), market.returns()
    old = table(heft, history(), results["2007":"2020-06"])
    years = range(2010, old.index.year.max() + 1)
    tests = [(old[old.index.year < year], old[old.index.year == year]) for year in years]
    tests = [(train, test) for train, test in tests if len(test)]
    chance = np.concatenate([chances(test, fit(train)) for train, test in tests])
    always = np.concatenate([np.full(len(test), (train["change"] > 0).mean()) for train, test in tests])
    past = pd.concat([test for _, test in tests])
    rule = fit(old)
    new = table(heft, news.archive(), results["2026-11-10":"2026-12-24"])
    groups = pd.cut(chance, [0, 0.5, 0.6, 1], labels=["below 50", "50 to 60", "above 60"])
    res = {
        "2010 to 2020, year by year": score(chance, always, (past["change"] > 0).to_numpy())
        | {"rose when Heft said": (past["change"] > 0).groupby(groups, observed=True).agg(["size", "mean"]).round(3).T.to_dict()},
        "10 November to 24 December 2026": score(
            chances(new, rule), np.full(len(new), rule["base"]), (new["change"] > 0).to_numpy()
        ),
        "AUC of the word list alone": [
            round(float(roc_auc_score(df["change"] > 0, df["words"])), 3) for df in (past, new)
        ],
        "AUC of yesterday's direction": [
            round(float(roc_auc_score(df["change"] > 0, results.shift().reindex(df.index))), 3) for df in (past, new)
        ],
        "stories per session": [float(df["stories"].median()) for df in (past, new)],
    }
    (news.CACHE / "record.json").unlink(missing_ok=True)
    scale.RULE.write_text(json.dumps(rule | {"sessions": len(old)}, indent=2) + "\n")
    OUT.write_text(json.dumps(res, indent=2) + "\n")
    print(json.dumps(res | {"rule": rule}, indent=2))


if __name__ == "__main__":
    main()
