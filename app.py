"""Web server for the Heft dashboard. Start it with ``python app.py``."""

import json
import re
import time
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock

import numpy as np
import pandas as pd
import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles

from heft import agenda, forecast, market, news, prices
from heft.desk import Desk, reasons

ROOT = Path(__file__).parent
RECORD = news.CACHE / "record.json"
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


def refresh():
    """Load slow sources once an hour, prices and new headlines once a minute."""
    with lock:
        if time.time() - state["hour"] > 3600:
            state.update(
                archive=news.archive(), close=prices.official("NASDAQ100"), fear=prices.official("VXNCLS"),
                agenda=agenda.refresh(), hour=time.time(), minute=0,
            )
        if time.time() - state["minute"] > 60:
            state["minute"] = time.time()
            start = now() - pd.Timedelta(days=52)
            try:
                state["prices"] = {name: prices.candles(coin, "15m", start) for name, coin in (
                    {"Nasdaq 100": prices.NASDAQ} | OTHERS).items()}
                state["fresh"] = news.live(state["archive"]["time"].iloc[-1])
            except OSError:
                if "prices" not in state or "fresh" not in state:
                    raise
            both = pd.concat([state["archive"], state["fresh"], news.collect()]).sort_values("time")
            state["news"] = both.drop_duplicates(["title", "source"], ignore_index=True)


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
    usual = float(state["fear"][:day - pd.Timedelta(days=1)].iloc[-1]) / np.sqrt(252)
    ends = pd.date_range(at, market.closing(day), periods=25)
    wide = usual * forecast.width(at, ends, rule)
    fan = [forecast.edges(gap + shift * k / 24, spread, rule).round(3).tolist() for k, spread in enumerate(wide)]
    return {
        "at": stamp(at), "gap": round(gap, 3), "shift": round(shift, 3), "usual": round(usual, 2),
        "chance": round(forecast.chance(gap + shift, wide[-1], rule), 3),
        "times": [stamp(when) for when in ends], "fan": fan,
    }, seen


def result(day):
    """
    Look up how a session ended.

    :param day: session date
    :return: official change of the Nasdaq 100 in percent, or None
    """
    change = 100 * state["close"].pct_change()
    return round(float(change[day]), 2) if day in change.index else None


def record():
    """
    Forecast all finished sessions again, each only from what was known before its opening.

    :return: list of dicts with day, chance, edges of the range and change
    """
    known = json.loads(RECORD.read_text()) if RECORD.exists() else []
    done = {row["day"] for row in known}
    for day in days():
        change = result(day)
        if change is not None and f"{day:%Y-%m-%d}" not in done:
            said, _ = judge(day)
            known.append({"day": f"{day:%Y-%m-%d}", "chance": said["chance"], "edges": said["fan"][-1], "change": change})
    RECORD.write_text(json.dumps(known))
    return known


def stories(seen, line):
    """
    Group the headlines of a night and measure what the price did in the half hour after each story.

    :param seen: judged headlines
    :param line: price of the Nasdaq contract
    :return: list of dicts, clear, repeated stories with a price reaction first
    """
    out = []
    for _, group in seen.groupby("story"):
        first = group.iloc[0]
        later = first["time"] + pd.Timedelta(minutes=30)
        move = 100 * (prices.at(line, later) / prices.at(line, first["time"]) - 1) if later <= now() else None
        out.append({
            "time": stamp(first["time"]), "title": first["title"], "source": first["source"], "url": first["url"],
            "told": len(group), "tone": round(float(group["tone"].mean()), 2), "words": reasons(first["title"]),
            "move": None if move is None else round(move, 2),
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
    day = pd.Timestamp(day)
    if day not in days():
        raise HTTPException(404, "There was no session on this day.")
    said, seen = judge(day)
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
