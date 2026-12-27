"""
Let an agent trade the past without money, to see whether Heft would have helped.

Every morning the agent gets what was known then: the overnight move, the forecast of Heft and its own results so far. It
decides, and only afterwards the simulation shows it how the day went. ``python trade.py`` needs no download.
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd

import evaluate
from heft import forecast, prices

OUT = Path("figures/trades.json")
COST = 0.02  # percent of the traded amount for every purchase and every sale
WARMUP = 250  # sessions the agent watches before it trusts its own results
CRISES = {
    "Financial crisis, Sep 2008 to Mar 2009": ("2008-09", "2009-03"), "Euro crisis, Jul to Sep 2011": ("2011-07", "2011-09"),
    "Late 2018, Oct to Dec": ("2018-10", "2018-12"), "Covid crash, Feb to Mar 2020": ("2020-02", "2020-03"),
}


def size(today, name, seen):
    """
    Hold less when the expected swings are larger than usual so far.

    :param today: what is known this morning
    :param name: which estimate of the swings to use
    :param seen: list of the estimates until today
    :return: part of the money to invest, never more than all of it
    """
    return min(1.0, np.median(seen) / today[name])


# Every idea gives the position for the day and for the following night: 1 is fully invested, -1 bets on a fall.
IDEAS = {
    "Buy and hold": lambda today, seen: (1, 1),
    "Only during the day": lambda today, seen: (1, 0),
    "Heft's direction": lambda today, seen: (1 if today["chance"] > 0.5 else -1, 0),
    "Against Heft's direction": lambda today, seen: (-1 if today["chance"] > 0.5 else 1, 0),
    "News tone": lambda today, seen: (np.sign(today["tone"]), 0),
    "Size by Heft's range": lambda today, seen: (size(today, "spread", seen["spread"]),) * 2,
    "Size by recent swings": lambda today, seen: (size(today, "recent", seen["recent"]),) * 2,
}


class Agent:
    """Follows the idea that worked best until yesterday, measured by return for the risk taken."""

    def __init__(self):
        """Start without experience."""
        self.results, self.choices = {name: [] for name in IDEAS}, []

    def choose(self):
        """
        Pick an idea.

        :return: name of the idea, buy and hold during the warm-up
        """
        past = np.array(list(self.results.values()))
        best = int((past.mean(axis=1) / (past.std(axis=1) + 1e-9)).argmax()) if past.shape[1] >= WARMUP else 0
        self.choices.append(list(IDEAS)[best])
        return self.choices[-1]

    def learn(self, results):
        """
        Remember what every idea would have earned today.

        :param results: dict of returns by idea
        """
        for name, value in results.items():
            self.results[name].append(value)


def simulate(mornings, outcomes, cost=COST):
    """
    Trade session after session.

    :param mornings: DataFrame by date with what is known at the opening
    :param outcomes: DataFrame by date with the move of the day and of the following night in percent
    :param cost: cost of every trade in percent
    :return: DataFrame of daily returns in percent by idea and for the agent, and the choices of the agent
    """
    agent, rows = Agent(), []
    held, seen = dict.fromkeys([*IDEAS, "Agent"], 0), {"spread": [], "recent": []}
    for today, outcome in zip(mornings.to_dict("records"), outcomes.to_dict("records"), strict=True):
        for name, values in seen.items():
            values.append(today[name])
        plans = {name: idea(today, seen) for name, idea in IDEAS.items()}
        plans["Agent"] = plans[agent.choose()]
        row = {}
        for name, (day, night) in plans.items():
            traded = abs(day - held[name]) + abs(night - day)
            row[name] = day * outcome["day"] + night * outcome["night"] - cost * traded
            held[name] = night
        rows.append(row)
        agent.learn({name: row[name] for name in IDEAS})
    return pd.DataFrame(rows, mornings.index), agent.choices


def scores(returns):
    """
    Sum up a series of daily returns.

    :param returns: Series in percent
    :return: dict with yearly return, yearly swings, return for the risk taken and the worst loss from a peak
    """
    money = (1 + returns / 100).cumprod()
    swings = returns.std() * np.sqrt(252)
    return {
        "return a year": round(100 * (money.iloc[-1] ** (252 / len(returns)) - 1), 1), "swings a year": round(swings, 1),
        "return per risk": round(returns.mean() * 252 / swings, 2) if swings else 0.0,
        "worst loss": round(100 * (money / money.cummax().clip(lower=1) - 1).min(), 1),
    }


def advantage(returns, other, rng, block=20):
    """
    Estimate how sure a better return per risk is, by drawing blocks of sessions again and again.

    :param returns: Series in percent
    :param other: Series to compare with
    :param rng: random generator
    :param block: sessions that stay together
    :return: list with the difference and its 95% interval
    """
    both = np.column_stack([returns, other])

    def gain(values):
        each = values.mean(axis=0) / values.std(axis=0) * np.sqrt(252)
        return each[0] - each[1]

    starts = rng.integers(len(both) - block, size=(2000, len(both) // block))
    drawn = [gain(both[(start[:, None] + np.arange(block)).ravel()]) for start in starts]
    return np.round([gain(both), *np.quantile(drawn, [0.025, 0.975])], 2).tolist()


def prepare(df, said, rule_spread):
    """
    Split sessions into what is known in the morning and what happens afterwards.

    :param df: sessions
    :param said: forecasts from evaluate.apply
    :param rule_spread: expected swings from Heft
    :return: DataFrames mornings and outcomes
    """
    mornings = pd.DataFrame({"chance": said["chance"], "tone": df["tone"], "spread": rule_spread, "recent": df["recent"]})
    return mornings, pd.DataFrame({"day": df["rest"], "night": df["gap"].shift(-1).fillna(0)})


def report(mornings, outcomes):
    """
    Trade one period and compare every idea with buying and holding.

    :param mornings: what is known in the morning
    :param outcomes: what happens afterwards
    :return: dict of scores and the DataFrame of daily returns
    """
    returns, choices = simulate(mornings, outcomes)
    free, _ = simulate(mornings, outcomes, cost=0)
    rng, out = np.random.default_rng(0), {}
    for name in returns:
        out[name] = scores(returns[name])
        if name != "Agent":  # without costs the agent would have chosen differently
            out[name]["return a year without costs"] = scores(free[name])["return a year"]
        if name != "Buy and hold" and (free[name] != 0).mean() > 0.5:
            out[name]["return per risk against holding"] = advantage(returns[name], returns["Buy and hold"], rng)
    counts = pd.Series(choices).value_counts(normalize=True).round(2)
    return out | {"sessions": len(returns), "choices of the agent": counts.to_dict()}, returns


def main():
    """Trade 2008 to 2020 and 2026 and save the results."""
    hours = json.loads(evaluate.HOURS.read_text())
    fear, close = prices.official("VXNCLS"), prices.official("NASDAQ100")
    swings = pd.read_csv(evaluate.SWINGS, index_col=0, parse_dates=True)["swing"]
    past = evaluate.load(evaluate.PAST, swings[:"2020"], fear, close, hours)
    recent = evaluate.load(evaluate.RECENT, swings["2026":], fear, close, hours)

    def forecasts(test, rule):
        spread = forecast.usual(test[evaluate.KNOWN], rule) * test["part"]
        return evaluate.apply(test, rule).assign(spread=spread)

    years = range(2008, 2021)
    said = pd.concat([
        forecasts(past[past.index.year == year], evaluate.learn(past[past.index.year < year], hours)) for year in years
    ])
    long, returns = report(*prepare(past.loc[said.index], said, said["spread"]))
    now = forecasts(recent, evaluate.learn(past, hours))
    short, _ = report(*prepare(recent, now, now["spread"]))
    change = past["change"].loc[said.index]
    inside = (said["low"] < change) & (change < said["high"])
    crises = {}
    for name, (start, end) in CRISES.items():
        crises[name] = {idea: round(100 * ((1 + returns[idea][start:end] / 100).prod() - 1), 1) for idea in returns}
        crises[name]["closes inside the range"] = round(100 * inside[start:end].mean())
    res = {"cost of a trade in percent": COST, "2008 to 2020": long, "2026": short, "crises, total return": crises}
    OUT.write_text(json.dumps(res, indent=2) + "\n")
    table = ["return a year", "return a year without costs", "swings a year", "return per risk", "worst loss",
             "return per risk against holding"]
    for name in ("2008 to 2020", "2026"):
        print(f"\n{name}, {res[name]['sessions']} sessions")
        print(pd.DataFrame({idea: res[name][idea] for idea in returns}).reindex(table).T.to_string())
        print(res[name]["choices of the agent"])
    print("\n", pd.DataFrame(crises).T.to_string())


if __name__ == "__main__":
    main()
