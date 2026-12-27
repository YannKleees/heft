"""Write down the forecast of today before the market opens. GitHub runs this on every trading day."""

import json
import sys
import time

import pandas as pd

import app
from heft import forecast, market
from heft.desk import Desk


def main():
    """Wait until 9:00 in New York, make the forecast and store it. With ``--test`` only print one for the next session."""
    today = app.now().tz_convert(market.ZONE).tz_localize(None).normalize()
    test = "--test" in sys.argv
    if not test and today not in market.sessions(today, today):
        return print("No session today.")
    app.state.update(desk=Desk(), rule=forecast.load())
    fixed = market.window(today)[1]
    if not test:
        time.sleep(max(0, (fixed + pd.Timedelta(minutes=1) - app.now()).total_seconds()))
    app.refresh()
    day = app.days()[-1] if test else today
    said, seen = app.judge(day)
    print(f"{day:%Y-%m-%d}: {len(seen)} headlines, chance of a rise {said['chance']}, range {said['edges']}")
    known, name = app.saved(app.LIVE), f"{day:%Y-%m-%d}"
    if test or name in known:
        return print("Nothing written.")
    if app.now() >= fixed + pd.Timedelta(minutes=30):
        return print("The market is already open, so nothing is written.")
    app.LIVE.write_text(json.dumps(known | {name: said | {"written": app.stamp(app.now())}}, indent=1) + "\n")


if __name__ == "__main__":
    main()
