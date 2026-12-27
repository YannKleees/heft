"""Everything Heft downloads, kept fresh in one place."""

import json
import time
from concurrent.futures import ThreadPoolExecutor
from threading import Lock

import pandas as pd

from heft import agenda, download, news, prices

WRITTEN = "https://raw.githubusercontent.com/YannKleees/heft/main/data/live.json"  # updated by GitHub before every opening
OTHERS = {
    "S&P 500": "xyz:SP500", "Nvidia": "xyz:NVDA", "Apple": "xyz:AAPL", "Alphabet": "xyz:GOOGL",
    "Oil": "xyz:CL", "Gold": "xyz:GOLD",
}


class Sources:
    """
    The newest prices, headlines, official values and events.

    After :meth:`refresh` it holds: line, the price of the Nasdaq contract, others, the prices of other markets,
    news, close, fear, swings,
    agenda and written, the forecasts that were stored in advance.
    """

    def __init__(self):
        """Start empty."""
        self.lock, self.ticking = Lock(), Lock()
        self.mids, self.asked = {}, 0
        self.loaded = {self.slow: 0, self.fast: 0}

    def slow(self):
        """Load what changes at most once a day."""
        with ThreadPoolExecutor() as pool:
            jobs = [
                pool.submit(news.archive), pool.submit(agenda.refresh),
                pool.submit(prices.official, "NASDAQ100"), pool.submit(prices.official, "VXNCLS"),
                pool.submit(prices.bars, prices.NASDAQ, "1h", pd.Timestamp.now("UTC") - pd.Timedelta(days=100)),
            ]
            self.archive, self.agenda, self.close, self.fear, hourly = [job.result() for job in jobs]
        self.swings = prices.swings(prices.daily(hourly))

        try:
            self.written = json.loads(download.read(WRITTEN, timeout=10, tries=1))
        except (OSError, ValueError):
            self.written = {}  # the copy that came with the code has to do

    def fast(self):
        """Load prices and the newest headlines."""
        with ThreadPoolExecutor() as pool:
            missed, feeds = pool.submit(news.live, self.archive["time"].iloc[-1]), pool.submit(news.collect)
            self.line, *lines = pool.map(self.history, [prices.NASDAQ, *OTHERS.values()])
        self.others = dict(zip(OTHERS, lines, strict=True))
        found = pd.concat([self.archive, missed.result(), feeds.result()])
        self.news = found.sort_values("time").drop_duplicates(["title", "source"], ignore_index=True)

    def history(self, coin):
        """
        Load the price of a contract until now. The last candle is still open and gets the time of this moment.

        :param coin: name of the contract
        :return: Series by time
        """
        now = pd.Timestamp.now("UTC")
        line = prices.bars(coin, "15m", now - pd.Timedelta(days=52))["close"]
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
