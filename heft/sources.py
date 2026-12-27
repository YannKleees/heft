"""Everything Heft downloads, kept fresh in one place."""

import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Lock

import pandas as pd

from heft import agenda, download, news, prices
from heft.assets import ASSETS, NASDAQ, OTHERS

WRITTEN = "https://raw.githubusercontent.com/YannKleees/heft/main/data/live.json"  # updated by GitHub before every opening
DATA = Path(__file__).parent.parent / "data"
COINS = {one.name: one.coin for one in ASSETS.values()} | OTHERS


class Sources:
    """
    The newest prices, headlines, official values and events.

    After :meth:`refresh` it holds: candles, the prices of every contract, news, agenda, close, the official values of the
    Nasdaq 100, fear, the volatility index, and written, the forecasts that were stored in advance.
    """

    def __init__(self):
        """Start empty."""
        self.lock, self.ticking = Lock(), Lock()
        self.mids, self.asked, self.candles = {}, 0, {}
        self.saved = pd.read_csv(DATA / "stocks_2026.csv", index_col=["stock", "date"], parse_dates=["date"])["swing"]
        index = pd.read_csv(DATA / "swings.csv", index_col=0, parse_dates=True)["swing"]
        self.saved = pd.concat([self.saved, pd.concat({NASDAQ: index})])
        self.loaded = {self.slow: 0, self.fast: 0}

    def slow(self):
        """Load what changes at most once a day."""
        with ThreadPoolExecutor() as pool:
            jobs = [
                pool.submit(news.archive), pool.submit(agenda.refresh),
                pool.submit(prices.official, "NASDAQ100"), pool.submit(prices.official, "VXNCLS"),
            ]
            self.archive, self.agenda, self.close, self.fear = [job.result() for job in jobs]

        try:
            self.written = json.loads(download.read(WRITTEN, timeout=10, tries=1))
        except (OSError, ValueError):
            self.written = {}  # the copy that came with the code has to do

    def fast(self):
        """Load prices and the newest headlines."""
        with ThreadPoolExecutor() as pool:
            missed, feeds = pool.submit(news.live, self.archive["time"].iloc[-1]), pool.submit(news.collect)
            found = zip(COINS.values(), pool.map(self.history, COINS.values()), strict=True)
        self.candles = {coin: candles for coin, candles in found if candles is not None}
        found = pd.concat([self.archive, missed.result(), feeds.result()])
        self.news = found.sort_values("time").drop_duplicates(["title", "source"], ignore_index=True)

    def history(self, coin):
        """
        Load the price of a contract until now, after the first time only what is new.

        The last candle is still open and gets the time of this moment.

        :param coin: name of the contract
        :return: DataFrame, see prices.bars. Without an answer what is known already, which can be None
        """
        now, known = pd.Timestamp.now("UTC"), self.candles.get(coin)
        start = now - pd.Timedelta(days=52) if known is None else known.index[-1] - pd.Timedelta(hours=1)
        try:
            new = prices.bars(coin, "15m", start)
        except (OSError, ValueError, KeyError):
            return known
        new.index = new.index.where(new.index <= now, now)
        return new if known is None else pd.concat([known[known.index < new.index[0]], new])

    def line(self, coin):
        """
        Give the price of a contract.

        :param coin: name of the contract
        :return: Series by time
        """
        return self.candles[coin]["close"]

    def swings(self, asset):
        """
        Give the swings of an index or stock, those of the last weeks measured on its contract.

        :param asset: key in ASSETS
        :return: Series by session date
        """
        new = prices.swings(prices.daily(self.candles[ASSETS[asset].coin], "15min"))
        return self.saved[asset].combine_first(new)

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
