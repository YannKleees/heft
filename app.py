"""Web server for the Heft dashboard. Start it with ``python app.py``."""

import json
import time
import urllib.error
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock

import pandas as pd
import uvicorn
from fastapi import Body, FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles

from heft import market, news, scale

ROOT = Path(__file__).parent
RECORD = news.CACHE / "record.json"
FIRST = "2026-11-10"  # the archive is complete from here on
lock = Lock()
state = {"news": None, "results": None, "updated": 0, "live": 0}


def refresh():
    """Load the archive and the Nasdaq results once an hour and new headlines once a minute."""
    with lock:
        now = time.time()
        if now - state["updated"] > 3600:
            state.update(news=news.archive(), results=market.returns(), updated=now, live=0)
        if now - state["live"] > 60:
            state["live"] = now
            try:
                fresh = news.live(state["news"]["time"].iloc[-1])
            except urllib.error.URLError:
                return  # keep the news we have and try again in a minute
            both = pd.concat([state["news"], fresh]).sort_values("time")
            state["news"] = both.drop_duplicates(["title", "source"], ignore_index=True)


def coming():
    """
    Find the session that the news of this moment belongs to.

    :return: session date
    """
    now = pd.Timestamp.now(market.ZONE).tz_localize(None)
    today = now.normalize() + pd.Timedelta(days=int(now.hour >= 16))
    return market.sessions(today, today + pd.Timedelta(days=10))[0]


def record():
    """
    Forecast all finished sessions, each from the news before its opening only.

    :return: list of dicts with day, chance, change in percent and number of stories
    """
    known = json.loads(RECORD.read_text()) if RECORD.exists() else []
    done = {row["day"] for row in known}
    for day, change in state["results"][FIRST:].items():
        if f"{day:%Y-%m-%d}" not in done:
            seen, chance = state["scale"].session(state["news"], day)
            known.append({
                "day": f"{day:%Y-%m-%d}", "chance": round(chance, 4), "change": round(change, 2),
                "stories": int(seen["story"].nunique()),
            })
    RECORD.write_text(json.dumps(known))
    return known


@asynccontextmanager
async def lifespan(app):
    """
    Load the models and all news before the first visitor arrives.

    :param app: the web app
    """
    state["scale"] = scale.Scale()
    refresh()
    record()
    yield


app = FastAPI(title="Heft", lifespan=lifespan)


@app.get("/api/record")
def past():
    """
    Show how good the forecasts were.

    :return: dict with this season's sessions, the coming session and the long test
    """
    refresh()
    return {
        "sessions": record(), "coming": f"{coming():%Y-%m-%d}",
        "tests": json.loads((ROOT / "figures/results.json").read_text()),
    }


@app.get("/api/session")
def session(day: str):
    """
    Show the weighed news of one session.

    :param day: session date
    :return: dict with the learned rule, the counting window and all headlines
    """
    refresh()
    day = pd.Timestamp(day)
    if day not in market.sessions(FIRST, coming()):
        raise HTTPException(404, "There was no session on this day.")
    seen, chance = state["scale"].session(state["news"], day)
    start, end = market.window(day)
    return {
        "day": f"{day:%Y-%m-%d}", "chance": round(chance, 4), "rule": state["scale"].rule,
        "start": f"{start:%Y-%m-%dT%H:%M:%SZ}", "end": f"{end:%Y-%m-%dT%H:%M:%SZ}",
        "headlines": scale.rows(seen),
    }


@app.post("/api/weigh")
def weigh(title: str = Body(embed=True, min_length=5, max_length=200)):
    """
    Judge a headline that the visitor made up.

    :param title: headline
    :return: dict with its tone and the words that point up or down
    """
    return {"tone": round(float(state["scale"].tone([title])[0]), 3), "words": scale.reasons(title)}


app.mount("/", StaticFiles(directory=ROOT / "web", html=True))

if __name__ == "__main__":
    uvicorn.run(app, port=8000)
