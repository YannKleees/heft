"""Web server for the Heft dashboard. Start it with ``python app.py``."""

import json
import re
import time
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock, Thread

import numpy as np
import pandas as pd
import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles

from heft import agenda, forecast, market, news, prices
from heft.desk import Desk

ROOT = Path(__file__).parent
RECORD = news.CACHE / "record.json"  # replayed forecasts, stored on the first start
LIVE = ROOT / "data/live.json"  # written by daily.py before the opening, never changed
SEASON = pd.Timestamp("2026-11-10")  # the news archive is complete from here on
SHARES = r"stock|shares|wall st|nasdaq|s&p|dow\b|equities"  # not oil or gas futures
OTHERS = {
    "S&P 500": "xyz:SP500", "Nvidia": "xyz:NVDA", "Apple": "xyz:AAPL", "Alphabet": "xyz:GOOGL",
    "Oil": "xyz:CL", "Gold": "xyz:GOLD",
}
lock = Lock()
state = {"hour": 0, "minute": 0}


def now():
    """
    Tell the time.

    :return: time in UTC
    """
    return pd.Timestamp.now("UTC")


def stamp(when):
    """
    Write a time for the web page.

    :param when: time in UTC
    :return: text
    """
    return f"{when:%Y-%m-%dT%H:%M:%SZ}"


def slow():
    """
    Load the sources that change at most once a day.

    :return: dict for the state
    """
    return {
        "archive": news.archive(), "close": prices.official("NASDAQ100"), "fear": prices.official("VXNCLS"),
        "agenda": agenda.refresh(),
    }


def fast():
    """
    Load prices and the newest headlines.

    :return: dict for the state
    """
    start = now() - pd.Timedelta(days=52)
    coins = {"Nasdaq 100": prices.NASDAQ} | OTHERS
    fresh = news.live(state["archive"]["time"].iloc[-1])
    both = pd.concat([state["archive"], fresh, news.collect()]).sort_values("time")
    return {
        "prices": {name: prices.candles(coin, "15m", start) for name, coin in coins.items()},
        "news": both.drop_duplicates(["title", "source"], ignore_index=True),
    }


def refresh():
    """Load slow sources once an hour and fast ones once a minute. If a source fails, keep the last answer."""
    with lock:
        for name, load, pause in (("hour", slow, 3600), ("minute", fast, 60)):
            if time.time() - state[name] > pause:
                try:
                    state.update(load())
                except (OSError, ValueError, KeyError):
                    if not state[name]:
                        raise
                state[name] = time.time()


def watch():
    """Keep collecting news and prices while nobody looks."""
    while True:
        time.sleep(60)
        try:
            refresh()
        except Exception as error:  # noqa: BLE001, one bad answer must not stop the collection
            print("Refresh failed:", error)


def days():
    """
    List the sessions that can be shown, the coming one last.

    :return: DatetimeIndex
    """
    today = now().tz_convert(market.ZONE).tz_localize(None).normalize()
    ahead = market.sessions(today, today + pd.Timedelta(days=10))
    coming = next(day for day in ahead if market.closing(day) > now())
    first = state["prices"]["Nasdaq 100"].index[0].tz_localize(None).normalize() + pd.Timedelta(days=5)
    return market.sessions(max(SEASON, first), coming)


def judge(day):
    """
    Make the forecast of one session, from what was known at 9:00 in New York or is known now.

    :param day: session date
    :return: tuple of the forecast as a dict and the judged headlines
    """
    start, end = market.window(day)
    at = min(end, now())
    line, rule = state["prices"]["Nasdaq 100"], state["rule"]
    gap = 100 * (prices.at(line, at) / prices.at(line, start) - 1)
    seen = state["desk"].night(state["news"], day)
    shift = forecast.shift(seen.groupby("story")["tone"].mean().tolist(), rule)
    before = start.tz_convert(market.ZONE).tz_localize(None).normalize()
    usual = float(state["fear"][:before - pd.Timedelta(days=1)].iloc[-1]) / np.sqrt(252)  # the newest value known at 9:00
    ends = pd.date_range(at, market.closing(day), periods=25)
    wide = usual * forecast.width(at, ends, rule)
    return {
        "at": stamp(at), "gap": round(gap, 3), "shift": round(shift, 3), "usual": round(usual, 2),
        "chance": round(forecast.chance(gap + shift, wide[-1], rule), 3),
        "times": [stamp(when) for when in ends], "spreads": wide.round(4).tolist(),
        "edges": forecast.edges(gap + shift, wide[-1], rule).round(3).tolist(),
        "closes": (gap + shift + wide[-1] * np.interp((np.arange(50) + 0.5) / 50, rule["levels"], rule["shape"])).round(3).tolist(),
        "levels": rule["levels"], "shape": rule["shape"],
    }, seen


def result(day):
    """
    Look up how a session ended.

    :param day: session date
    :return: official change of the Nasdaq 100 in percent, or None
    """
    change = 100 * state["close"].pct_change()
    return round(float(change[day]), 2) if day in change.index else None


def saved(path):
    """
    Read stored forecasts.

    :param path: LIVE or RECORD
    :return: dict of forecasts by day
    """
    return json.loads(path.read_text()) if path.exists() else {}


def forecasts(day):
    """
    Look up a stored forecast or make it. Late headlines cannot change a stored one.

    :param day: session date
    :return: tuple of the forecast as a dict and the judged headlines
    """
    said, seen = judge(day)
    return (saved(RECORD) | saved(LIVE)).get(f"{day:%Y-%m-%d}", said), seen


def record():
    """
    Compare the forecasts of all finished sessions with the real close.

    :return: list of dicts with day, chance, edges of the range, change and whether it was written down in advance
    """
    replays, live, out = saved(RECORD), saved(LIVE), []
    for day in days():
        change, name = result(day), f"{day:%Y-%m-%d}"
        if change is None:
            continue
        if name not in replays | live:
            replays[name], _ = judge(day)
        said = (replays | live)[name]
        out.append({"day": name, "chance": said["chance"], "edges": said["edges"], "change": change, "live": name in live})
    RECORD.write_text(json.dumps(replays))
    return out


def stories(seen, line):
    """
    Group the headlines of a night and measure what the price did in the half hours before and after each story.

    :param seen: judged headlines
    :param line: price of the Nasdaq contract
    :return: list of dicts, clear, repeated stories with a price reaction first
    """
    out = []
    for _, group in seen.groupby("story"):
        first, typical = group.iloc[0], group.loc[(group["tone"] - group["tone"].mean()).abs().idxmin()]
        later = first["time"] + pd.Timedelta(minutes=30)
        move = 100 * (prices.at(line, later) / prices.at(line, first["time"]) - 1) if later <= now() else None
        before = 100 * (prices.at(line, first["time"]) / prices.at(line, first["time"] - pd.Timedelta(minutes=30)) - 1)
        out.append({
            "time": stamp(first["time"]), "title": typical["title"], "source": typical["source"], "url": typical["url"],
            "told": len(group), "tone": round(float(group["tone"].mean()), 2),
            "before": round(before, 2), "move": None if move is None else round(move, 2),
        })
    broad = [1 if re.search(SHARES, one["title"], re.IGNORECASE) else 0.2 for one in out]
    weight = [w * abs(one["move"] or 0) * one["told"] * (0.3 + abs(one["tone"])) for w, one in zip(broad, out, strict=True)]
    return [out[i] for i in np.argsort(weight)[::-1]]


@asynccontextmanager
async def lifespan(app):
    """
    Load the models, prices and news before the first visitor arrives.

    :param app: the web app
    """
    state.update(desk=Desk(), rule=forecast.load())
    refresh()
    record()
    Thread(target=watch, daemon=True).start()
    yield


app = FastAPI(title="Heft", lifespan=lifespan)


@app.get("/api/record")
def past():
    """
    Show how good the forecasts were.

    :return: dict with the finished sessions, the coming session and the long tests
    """
    refresh()
    return {
        "sessions": record(), "coming": f"{days()[-1]:%Y-%m-%d}",
        "tests": json.loads((ROOT / "figures/results.json").read_text()),
    }


@app.get("/api/session")
def session(day: str):
    """
    Show the night before one session, its forecast and what happened.

    :param day: session date
    :return: dict with prices, forecast, stories, events and other markets
    """
    refresh()
    day = pd.to_datetime(day, errors="coerce")
    if day not in days():
        raise HTTPException(404, "There was no session on this day.")
    said, seen = forecasts(day)
    start, closing, at = market.window(day)[0], market.closing(day), pd.Timestamp(said["at"])
    others, line = {}, state["prices"]["Nasdaq 100"]
    for name in OTHERS:
        one = state["prices"][name]
        base = prices.at(one, start)
        others[name] = [round(100 * (value / base - 1), 2) for value in [base, *one[start:at], prices.at(one, at)]]
    base, plan = prices.at(line, start), state["agenda"]
    known = plan["from"] <= f"{day:%Y-%m-%d}" <= plan["until"]
    return said | {
        "day": f"{day:%Y-%m-%d}", "close": float(state["close"][:day - pd.Timedelta(days=1)].iloc[-1]),
        "start": stamp(start), "opening": stamp((day + pd.Timedelta(hours=9.5)).tz_localize(market.ZONE).tz_convert("UTC")),
        "closing": stamp(closing), "result": result(day),
        "price": [[stamp(when), round(100 * (value / base - 1), 3)] for when, value in line[start:closing].items()],
        "stories": stories(seen, line), "others": others,
        "events": [one for one in plan["events"] if stamp(start) < one["time"] < stamp(closing)] if known else None,
    }


app.mount("/", StaticFiles(directory=ROOT / "web", html=True))

if __name__ == "__main__":
    uvicorn.run(app, port=8000)
