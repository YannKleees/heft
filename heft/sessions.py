"""Forecast sessions, store the forecasts and compare them with what happened."""

import json
import re
from threading import Lock

import pandas as pd

from heft import forecast, market, news, prices
from heft.assets import ASSETS, NASDAQ
from heft.sources import COINS, DATA

REPLAYS = news.CACHE / "record.json"  # forecasts of past sessions, calculated once
LIVE = DATA / "live.json"  # written down before the opening, never changed
LOCK = Lock()
FIGURES = DATA.parent / "figures"
SEASON = pd.Timestamp("2026-11-10")  # the news archive is complete from here on
SHARES = r"stock|shares|wall st|nasdaq|s&p|dow\b|equities"  # not oil or gas futures


def stamp(when):
    """
    Write a time for the web page.

    :param when: time in UTC
    :return: text
    """
    return f"{when:%Y-%m-%dT%H:%M:%SZ}"


def saved(path):
    """
    Read stored forecasts.

    :param path: REPLAYS or LIVE
    :return: dict of forecasts by asset and day
    """
    return json.loads(path.read_text()) if path.exists() else {}


def available(sources, desk):
    """
    Collect every index or stock whose price source answers.

    :param sources: refreshed Sources
    :param desk: Desk that judges headlines
    :return: dict of Sessions by asset
    """
    return {asset: Sessions(sources, desk, asset) for asset, one in ASSETS.items() if one.coin in sources.candles}


class Sessions:
    """All sessions of one index or stock that Heft can show, the coming one last."""

    def __init__(self, sources, desk, asset=NASDAQ, replays=REPLAYS, live=LIVE):
        """
        Bring together what a forecast needs.

        :param sources: refreshed Sources
        :param desk: Desk that judges headlines
        :param asset: key in ASSETS
        :param replays: file for forecasts that were calculated later
        :param live: file for forecasts that were written down in advance
        """
        self.sources, self.desk, self.asset, self.replays, self.live = sources, desk, asset, replays, live
        self.name, self.coin, self.about = ASSETS[asset]
        self.rule = forecast.load(forecast.RULE if asset == NASDAQ else forecast.STOCKS)
        self.sizes = self.past_moves()

    def past_moves(self):
        """
        List how large moves have been since June 2026, to tell whether a new one is normal.

        :return: dict with the sorted sizes in percent of nights, from the last close until 9:00, and of whole days
        """
        if self.asset == NASDAQ:
            df = pd.read_csv(DATA / "recent.csv").rename(columns={"gap": "9"})
        else:
            df = pd.read_csv(DATA / "stocks_2026.csv").query("stock == @self.asset")
        return {name: sorted(df[column].abs().round(2)) for name, column in (("nights", "9"), ("days", "change"))}

    def limits(self):
        """
        Give the sizes from which a move is larger than usual or unusual.

        :return: dict with the moves in percent that 3 of 10 and 1 of 10 nights and days pass
        """
        return {name: [sizes[int(share * len(sizes))] for share in (0.7, 0.9)] for name, sizes in self.sizes.items()}

    @property
    def line(self):
        """
        Give the price of the contract.

        :return: Series by time
        """
        return self.sources.line(self.coin)

    @property
    def close(self):
        """
        Give the closing prices. For the index they are official, for a stock it is the price of the contract at the close.

        :return: Series by session date
        """
        if self.asset == NASDAQ:
            return self.sources.close
        days = market.sessions(self.line.index[0].tz_localize(None).normalize() + pd.Timedelta(days=1), self.today())
        days = [day for day in days if market.closing(day) <= self.now()]
        return pd.Series([prices.at(self.line, market.closing(day)) for day in days], days)

    def now(self):
        """
        Tell the time.

        :return: time in UTC
        """
        return pd.Timestamp.now("UTC")

    def today(self):
        """
        Tell the date in New York.

        :return: date
        """
        return self.now().tz_convert(market.ZONE).tz_localize(None).normalize()

    def days(self):
        """
        List the sessions that can be shown.

        :return: DatetimeIndex
        """
        ahead = market.sessions(self.today(), self.today() + pd.Timedelta(days=10))
        coming = next(day for day in ahead if market.closing(day) > self.now())
        first = self.line.index[0].tz_localize(None).normalize() + pd.Timedelta(days=5)
        return market.sessions(max(SEASON, first), coming)

    def seen(self, day, until=None):
        """
        Judge the headlines of the night before a session.

        :param day: session date
        :param until: another end than 9:00
        :return: DataFrame of headlines with tone and story
        """
        news = self.sources.news
        return self.desk.night(news[news["title"].str.contains(self.about)], day, until)

    def judge(self, day):
        """
        Make a forecast from what was known at 9:00 in New York, or is known now if that is earlier.

        :param day: session date
        :return: dict with the moment of the forecast, the range and what it is made of
        """
        start, end = market.window(day)
        at, closing, rule = min(end, self.now()), market.closing(day), self.rule
        gap = prices.move(self.line, start, at)
        tones = self.seen(day).groupby("story")["tone"].mean().tolist() if rule["news"] else []
        shift = forecast.shift(tones, rule)
        days = market.sessions(day - pd.Timedelta(days=15), day)
        known = forecast.facts(self.sources.swings(self.asset), self.sources.fear, days).loc[[day]]
        known["jump"] = forecast.jump(gap, known["month"])
        usual = float(forecast.usual(known, rule).iloc[0])
        spreads = usual * forecast.width(at, pd.date_range(at, closing, periods=25), rule)
        middle, spread = gap + shift, spreads[-1]
        return {
            "at": stamp(at), "gap": round(gap, 3), "shift": round(shift, 3), "usual": round(usual, 2),
            "chance": round(forecast.chance(middle, spread, rule), 3),
            "edges": forecast.edges(middle, spread, rule).round(3).tolist(),
            "spreads": spreads.round(4).tolist(), "noise": round(forecast.NOISE * usual, 4),
            "jump": {"weight": rule["weights"][-1], "month": round(float(known["month"].iloc[0]), 4)},
        }

    def write_down(self, day):
        """
        Store the forecast of a session, but only in the half hour between 9:00 and the opening and only once.

        :param day: session date
        :return: True when it was stored
        """
        end, name, known = market.window(day)[1], f"{day:%Y-%m-%d}", saved(self.live)
        mine = known.get(self.asset, {})
        if name in mine or not end <= self.now() < end + pd.Timedelta(minutes=30):
            return False
        if self.line.index[-1] < end:
            return False  # the contract stopped trading
        said = self.judge(day) | {"written": stamp(self.now())}
        self.live.write_text(json.dumps(known | {self.asset: mine | {name: said}}, indent=1) + "\n")
        return True

    def close_before(self, day):
        """
        Look up the official close before a session. It appears hours late, until then the contract fills the gap.

        :param day: session date
        :return: index level or price
        """
        last = self.close[:market.before(day)]
        missed = prices.move(self.line, market.closing(last.index[-1]), market.window(day)[0])
        return round(float(last.iloc[-1]) * (1 + missed / 100), 2)

    def results(self):
        """
        List how the finished sessions ended.

        :return: Series by session date with the change since the close before in percent
        """
        return (100 * self.close.pct_change()).dropna().round(2)

    def in_advance(self):
        """
        Collect the forecasts that were written down before the opening.

        :return: dict by day
        """
        return saved(self.live).get(self.asset, {}) | self.sources.written.get(self.asset, {})

    def record(self):
        """
        Compare the forecasts of all finished sessions with the real close.

        :return: list of dicts with day, chance, edges, change and live, whether it was written down in advance
        """
        with LOCK:
            known, live, out = saved(self.replays), self.in_advance(), []
            replays, results = known.setdefault(self.asset, {}), self.results()
            for day in self.days():
                name = f"{day:%Y-%m-%d}"
                if day not in results:
                    continue
                if name not in replays | live:
                    replays[name] = self.judge(day)
                said = (replays | live)[name]
                out.append({
                    "day": name, "chance": said["chance"], "edges": said["edges"], "change": float(results[day]),
                    "live": name in live,
                })
            fresh = self.replays.with_suffix(".new")
            fresh.write_text(json.dumps(known))
            fresh.replace(self.replays)
        return out

    def overview(self):
        """
        Collect what the web page shows besides a single session.

        :return: dict with the finished sessions and the coming one
        """
        return {"asset": self.asset, "sessions": self.record(), "coming": f"{self.days()[-1]:%Y-%m-%d}"}

    def stories(self, seen):
        """
        Group headlines into stories and measure what the price did in the half hour after each one.

        :param seen: judged headlines
        :return: list of dicts, clear and repeated stories with a price reaction first
        """
        out = []
        for _, group in seen.groupby("story"):
            time, tone = group["time"].iloc[0], group["tone"].mean()
            typical = group.loc[(group["tone"] - tone).abs().idxmin()]
            later = time + pd.Timedelta(minutes=30)
            move = prices.move(self.line, time, later) if later <= self.now() else None
            broad = 1 if self.asset != NASDAQ or re.search(SHARES, typical["title"], re.IGNORECASE) else 0.2
            out.append((broad * abs(move or 0) * len(group) * (0.3 + abs(tone)), {
                "time": stamp(time), "title": typical["title"], "source": typical["source"], "url": typical["url"],
                "told": len(group), "tone": round(float(tone), 2), "move": None if move is None else round(move, 2),
            }))
        return [story for _, story in sorted(out, key=lambda one: -one[0])]

    def events(self, day):
        """
        List the scheduled US data between the last close and the end of a session.

        :param day: session date
        :return: list of dicts
        """
        start, end = stamp(market.window(day)[0]), stamp(market.closing(day))
        return [one for one in self.sources.agenda if start < one["time"] < end]

    def tick(self):
        """
        Tell where all prices stand now, compared with the last close in New York.

        :return: dict with the time and the moves in percent by name, or None
        """
        mids, start = self.sources.tick(), market.window(self.days()[-1])[0]
        if not mids:
            return None
        moves = {
            name: round(100 * (mids[coin] / prices.at(self.sources.line(coin), start) - 1), 3)
            for name, coin in COINS.items() if coin in mids and coin in self.sources.candles
        }
        return {"time": stamp(self.now()), "moves": moves}

    def others(self, start, end):
        """
        List how the other contracts moved, one value an hour.

        :param start: first moment
        :param end: last moment
        :return: dict of lists of moves in percent by name
        """
        lines = {
            name: prices.path(self.sources.line(coin), start, end)
            for name, coin in COINS.items() if name != self.name and coin in self.sources.candles
        }
        return {name: [round(move, 2) for _, move in [*line[:-1:4], line[-1]]] for name, line in lines.items()}

    def show(self, day):
        """
        Collect everything the web page shows for one session.

        :param day: session date
        :return: dict
        """
        name, results = f"{day:%Y-%m-%d}", self.results()
        result = float(results[day]) if day in results else None
        said = (saved(self.replays).get(self.asset, {}) | self.in_advance()).get(name) or self.judge(day)
        start, closing = market.window(day)[0], market.closing(day)
        until = closing if result is None else pd.Timestamp(said["at"])
        return said | self.sizes | {
            "asset": self.asset, "name": self.name, "day": name, "close": self.close_before(day), "result": result,
            "levels": self.rule["levels"], "shape": self.rule["shape"],
            "start": stamp(start), "nine": stamp(market.window(day)[1]),
            "opening": stamp(market.opening(day)), "closing": stamp(closing),
            "price": [[stamp(when), round(move, 3)] for when, move in prices.path(self.line, start, closing)],
            "others": self.others(start, until),
            "stories": self.stories(self.seen(day, None if result is not None else self.now())), "events": self.events(day),
        }
