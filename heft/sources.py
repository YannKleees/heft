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
        self.lock, self.ticking = Lock(), Lock()
        self.mids, self.asked = {}, 0
        self.loaded = {self.slow: 0, self.fast: 0}

    def slow(self):
        """Load what changes at most once a day."""
        self.archive, self.agenda = news.archive(), agenda.refresh()
        self.close, self.fear = prices.official("NASDAQ100"), prices.official("VXNCLS")

    def fast(self):
        """Load prices and the newest headlines."""
        lines = {coin: self.history(coin) for coin in [prices.NASDAQ, *OTHERS.values()]}
        self.line, self.others = lines[prices.NASDAQ], {name: lines[coin] for name, coin in OTHERS.items()}
        found = pd.concat([self.archive, news.live(self.archive["time"].iloc[-1]), news.collect()])
        self.news = found.sort_values("time").drop_duplicates(["title", "source"], ignore_index=True)

    def history(self, coin):
        """
        Load the price of a contract until now. The last candle is still open and gets the time of this moment.

        :param coin: name of the contract
        :return: Series by time
        """
        now = pd.Timestamp.now("UTC")
        line = prices.candles(coin, "15m", now - pd.Timedelta(days=52))
        return line.set_axis(line.index.where(line.index <= now, now))

    def tick(self):
        """
        Ask for the newest prices, at most every two seconds however many people watch.

        :return: dict of prices by contract, empty when the source did not answer
        """
        with self.ticking:
            if time.time() - self.asked > 1.9:
                self.asked = time.time()
                try:
                    self.mids = prices.newest()
                except (OSError, ValueError):
                    self.mids = {}
            return self.mids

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
