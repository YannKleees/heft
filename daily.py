"""Write down the forecast of today before the market opens. GitHub runs this on every trading day."""

import sys
import time

import pandas as pd

from heft import forecast, market
from heft.desk import Desk
from heft.sessions import Sessions
from heft.sources import Sources


def main():
    """Wait until 9:00 in New York, then store the forecast. With ``--test`` only print one for the next session."""
    sources, test = Sources(), "--test" in sys.argv
    sessions = Sessions(sources, Desk(), forecast.load())
    today = sessions.today()
    if not test and today not in market.sessions(today, today):
        return print("No session today.")
    if not test:
        ready = market.window(today)[1] + pd.Timedelta(minutes=1)
        time.sleep(max(0, (ready - sessions.now()).total_seconds()))
    sources.refresh()
    day = sessions.days()[-1] if test else today
    said = sessions.judge(day, sessions.seen(day))
    print(f"{day:%Y-%m-%d}: chance of a rise {said['chance']}, range {said['edges'][0]} to {said['edges'][-1]}")
    print("Written down." if not test and sessions.write_down(day) else "Nothing written.")


if __name__ == "__main__":
    main()
