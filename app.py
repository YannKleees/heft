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

from heft import forecast
from heft.desk import Desk
from heft.sessions import Sessions
from heft.sources import Sources

ROOT = Path(__file__).parent


@asynccontextmanager
async def lifespan(app):
    """
    Load the models, prices and news before the first visitor arrives.

    :param app: the web app
    """
    app.state.sources = Sources()
    app.state.sources.refresh()
    app.state.sessions = Sessions(app.state.sources, Desk(), forecast.load())
    app.state.sessions.record()
    Thread(target=app.state.sources.watch, daemon=True).start()
    yield


app = FastAPI(title="Heft", lifespan=lifespan)


@app.get("/api/record")
def record():
    """
    Show how good the forecasts were.

    :return: dict with the finished sessions, the coming session and the long tests
    """
    sessions = app.state.sessions
    return {
        "sessions": sessions.record(), "coming": f"{sessions.days()[-1]:%Y-%m-%d}",
        "tests": json.loads((ROOT / "figures/results.json").read_text()),
        "trades": json.loads((ROOT / "figures/trades.json").read_text()),
    }


@app.get("/api/session")
def session(day: str):
    """
    Show one session: the night before, the forecast and what happened.

    :param day: session date
    :return: dict, see Sessions.show
    """
    day = pd.to_datetime(day, errors="coerce")
    if day not in app.state.sessions.days():
        raise HTTPException(404, "There was no session on this day.")
    return app.state.sessions.show(day)


@app.get("/api/live")
async def live():
    """
    Send the newest prices every two seconds for as long as somebody watches.

    :return: stream of server-sent events, see Sessions.tick
    """
    async def ticks():
        while True:
            if tick := await run_in_threadpool(app.state.sessions.tick):
                yield f"data: {json.dumps(tick)}\n\n"
            await asyncio.sleep(2)

    return StreamingResponse(ticks(), media_type="text/event-stream", headers={"Cache-Control": "no-store"})


app.mount("/", StaticFiles(directory=ROOT / "web", html=True))

if __name__ == "__main__":
    uvicorn.run(app, port=8000, timeout_graceful_shutdown=1)
