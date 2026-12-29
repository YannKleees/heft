"""Web server for the Heft dashboard. Start it with ``python app.py``."""

import asyncio
import json
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Thread

import pandas as pd
import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles

from heft.assets import NASDAQ
from heft.desk import Desk
from heft.sessions import FIGURES, available
from heft.sources import Sources

ROOT = Path(__file__).parent


@asynccontextmanager
async def lifespan(app):
    """
    Load the models, prices and news before the first visitor arrives.

    :param app: the web app
    """
    sources, desk = Sources(), Desk()
    sources.refresh()
    app.state.sessions = available(sources, desk)
    for one in app.state.sessions.values():
        one.record()
    Thread(target=sources.watch, daemon=True).start()
    yield


app = FastAPI(title="Heft", lifespan=lifespan)


def tests():
    """
    Read the long tests.

    :return: dict with the tests of the index, the simulated trades and the tests of the stocks
    """
    names = {"tests": "results", "trades": "trades", "stocks": "stocks"}
    return {name: json.loads((FIGURES / f"{file}.json").read_text()) for name, file in names.items()}


def find(asset):
    """
    Look up an index or stock.

    :param asset: key in ASSETS
    :return: its Sessions
    """
    if asset not in app.state.sessions:
        raise HTTPException(404, "Heft does not know this stock.")
    return app.state.sessions[asset]


@app.get("/api/assets")
def assets():
    """
    List what can be forecast.

    :return: dict of names
    """
    return {asset: one.name for asset, one in app.state.sessions.items()}


@app.get("/api/record")
def record(asset: str = NASDAQ):
    """
    Show how good the forecasts were.

    :param asset: key in ASSETS
    :return: dict with the finished sessions, the coming session and the long tests
    """
    closes = {name: one.close_before(one.days()[-1]) for name, one in app.state.sessions.items()}
    limits = {name: one.limits() for name, one in app.state.sessions.items()}
    return find(asset).overview() | tests() | {"closes": closes, "limits": limits}


@app.get("/api/session")
def session(day: str, asset: str = NASDAQ):
    """
    Show one session: the night before, the forecast and what happened.

    :param day: session date
    :param asset: key in ASSETS
    :return: dict, see Sessions.show
    """
    day = pd.to_datetime(day, errors="coerce")
    if day not in find(asset).days():
        raise HTTPException(404, "There was no session on this day.")
    return find(asset).show(day)


@app.get("/api/live")
async def live():
    """
    Send the newest prices every two seconds for as long as somebody watches.

    :return: stream of server-sent events, see Sessions.tick
    """
    async def ticks():
        while True:
            if tick := await run_in_threadpool(next(iter(app.state.sessions.values())).tick):
                yield f"data: {json.dumps(tick)}\n\n"
            await asyncio.sleep(2)

    return StreamingResponse(ticks(), media_type="text/event-stream", headers={"Cache-Control": "no-store"})


app.mount("/", StaticFiles(directory=ROOT / "web", html=True))

if __name__ == "__main__":
    uvicorn.run(app, port=8000, timeout_graceful_shutdown=1)
