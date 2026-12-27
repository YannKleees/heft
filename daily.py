"""Write down the forecasts of today before the market opens. GitHub runs this on every trading day."""

import sys
import time

import pandas as pd

from heft import market
from heft.assets import ASSETS
from heft.desk import Desk
from heft.sessions import available
from heft.sources import Sources


def load(sources, latest):
    """
    Load prices and news. When an important source does not answer, try again until it is too late.

    :param sources: Sources
    :param latest: time in UTC
    """
    while True:
        try:
            return sources.refresh()
        except Exception as error:  # noqa: BLE001, any answer can be broken
            if pd.Timestamp.now("UTC") > latest:
                raise
            print("Trying again:", error)
            time.sleep(20)


def main():
    """Wait until 9:00 in New York, then store the forecasts. With ``--test`` only print those for the next session."""
    sources, desk, test = Sources(), Desk(), "--test" in sys.argv
    now = pd.Timestamp.now("UTC")
    today = now.tz_convert(market.ZONE).tz_localize(None).normalize()
    if not test and today not in market.sessions(today, today):
        return print("No session today.")
    if not test:
        time.sleep(max(0, (market.window(today)[1] + pd.Timedelta(minutes=1) - now).total_seconds()))
    load(sources, now if test else market.opening(today) - pd.Timedelta(minutes=5))
    every = available(sources, desk)
    failed = [asset for asset in ASSETS if asset not in every]
    for asset, one in every.items():
        try:
            day = one.days()[-1] if test else today
            written = not test and one.write_down(day)
            low, *_, high = one.judge(day)["edges"]
            print(f"{day:%Y-%m-%d} {one.name}: {low} to {high}, {'written down' if written else 'nothing written'}")
            if not test and f"{day:%Y-%m-%d}" not in one.in_advance():
                failed.append(asset)
        except Exception as error:  # noqa: BLE001, one stock must not stop the others
            print(f"{asset}: {error!r}")
            failed.append(asset)
    if failed:
        sys.exit(f"No forecast for {', '.join(failed)}")


if __name__ == "__main__":
    main()
