"""Everything Heft downloads, kept fresh in one place."""

import time
from threading import Lock

import pandas as pd

from heft import agenda, news, prices

OTHERS = {
    "S&P 500": "xyz:SP500", "Nvidia": "xyz:NVDA", "Apple": "xyz:AAPL", "Alphabet": "xyz:GOOGL",
    "Oil": "xyz:CL", "Gold": "xyz:GOLD",
}


class Sources:
    """
    The newest prices, headlines, official values and events.

    After :meth:`refresh` it holds: line, the price of the Nasdaq contract, others, the prices of other markets,
    news, close, fear and agenda.
    """

    def __init__(self):
        """Start empty."""
        self.lock = Lock()
        self.loaded = {self.slow: 0, self.fast: 0}

    def slow(self):
        """Load what changes at most once a day."""
        self.archive, self.agenda = news.archive(), agenda.refresh()
        self.close, self.fear = prices.official("NASDAQ100"), prices.official("VXNCLS")

    def fast(self):
        """Load prices and the newest headlines."""
        start = pd.Timestamp.now("UTC") - pd.Timedelta(days=52)
        self.line = prices.candles(prices.NASDAQ, "15m", start)
        self.others = {name: prices.candles(coin, "15m", start) for name, coin in OTHERS.items()}
        found = pd.concat([self.archive, news.live(self.archive["time"].iloc[-1]), news.collect()])
        self.news = found.sort_values("time").drop_duplicates(["title", "source"], ignore_index=True)

    def refresh(self):
        """Load slow sources once an hour and fast ones once a minute. If one fails, keep its last answer."""
        with self.lock:
            for load, pause in ((self.slow, 3600), (self.fast, 60)):
                if time.time() - self.loaded[load] > pause:
                    try:
                        load()
                    except (OSError, ValueError, KeyError):
                        if not self.loaded[load]:
                            raise
                    self.loaded[load] = time.time()

    def watch(self):
        """Keep collecting while nobody looks, because feeds only show the latest headlines."""
        while True:
            time.sleep(60)
            try:
                self.refresh()
            except Exception as error:  # noqa: BLE001, one bad answer must not stop the collection
                print("Refresh failed:", error)
