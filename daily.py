"""Write down the forecasts of today before the market opens. GitHub runs this on every trading day."""

import sys
import time

import pandas as pd

from heft import market
from heft.assets import ASSETS
from heft.desk import Desk
from heft.sessions import Sessions
from heft.sources import Sources


def main():
    """Wait until 9:00 in New York, then store the forecasts. With ``--test`` only print those for the next session."""
    sources, desk, test = Sources(), Desk(), "--test" in sys.argv
    every = [Sessions(sources, desk, asset) for asset in ASSETS]
    today = every[0].today()
    if not test and today not in market.sessions(today, today):
        return print("No session today.")
    if not test:
        ready = market.window(today)[1] + pd.Timedelta(minutes=1)
        time.sleep(max(0, (ready - every[0].now()).total_seconds()))
    sources.refresh()
    for one in every:
        day = one.days()[-1] if test else today
        written = not test and one.write_down(day)
        low, *_, high = one.judge(day)["edges"]
        print(f"{day:%Y-%m-%d} {one.name}: {low} to {high}, {'written down' if written else 'nothing written'}")


if __name__ == "__main__":
    main()
