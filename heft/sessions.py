"""Forecast sessions, store the forecasts and compare them with what happened."""

import json
import re
from pathlib import Path
from threading import Lock

import pandas as pd

from heft import forecast, market, news, prices
from heft.sources import OTHERS

REPLAYS = news.CACHE / "record.json"  # forecasts of past sessions, calculated once
LIVE = Path(__file__).parent.parent / "data/live.json"  # written down before the opening, never changed
FIGURES = Path(__file__).parent.parent / "figures"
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
    :return: dict of forecasts by day
    """
    return json.loads(path.read_text()) if path.exists() else {}


class Sessions:
    """All sessions that Heft can show, the coming one last."""

    def __init__(self, sources, desk, rule, replays=REPLAYS, live=LIVE):
        """
        Bring together what a forecast needs.

        :param sources: refreshed Sources
        :param desk: Desk that judges headlines
        :param rule: learned rule of heft.forecast
        :param replays: file for forecasts that were calculated later
        :param live: file for forecasts that were written down in advance
        """
        self.sources, self.desk, self.rule = sources, desk, rule
        self.replays, self.live, self.lock = replays, live, Lock()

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
        first = self.sources.line.index[0].tz_localize(None).normalize() + pd.Timedelta(days=5)
        return market.sessions(max(SEASON, first), coming)

    def seen(self, day):
        """
        Judge the headlines of the night before a session.

        :param day: session date
        :return: DataFrame of headlines with tone and story
        """
        return self.desk.night(self.sources.news, day)

    def judge(self, day, seen):
        """
        Make a forecast from what was known at 9:00 in New York, or is known now if that is earlier.

        :param day: session date
        :param seen: judged headlines of the night
        :return: dict with the moment of the forecast, the range and what it is made of
        """
        start, end = market.window(day)
        at, closing, rule = min(end, self.now()), market.closing(day), self.rule
        gap = prices.move(self.sources.line, start, at)
        shift = forecast.shift(seen.groupby("story")["tone"].mean().tolist(), rule)
        days = market.sessions(day - pd.Timedelta(days=15), day)
        usual = float(forecast.usual(forecast.facts(self.sources.swings, self.sources.fear, days), rule)[day])
        spreads = usual * forecast.width(at, pd.date_range(at, closing, periods=25), rule)
        middle, spread = gap + shift, spreads[-1]
        return {
            "at": stamp(at), "gap": round(gap, 3), "shift": round(shift, 3), "usual": round(usual, 2),
            "chance": round(forecast.chance(middle, spread, rule), 3),
            "edges": forecast.edges(middle, spread, rule).round(3).tolist(),
            "spreads": spreads.round(4).tolist(), "noise": round(forecast.NOISE * usual, 4),
            "levels": rule["levels"], "shape": rule["shape"],
        }

    def write_down(self, day):
        """
        Store the forecast of a session, but only in the half hour between 9:00 and the opening and only once.

        :param day: session date
        :return: True when it was stored
        """
        end, name, known = market.window(day)[1], f"{day:%Y-%m-%d}", saved(self.live)
        if name in known or not end <= self.now() < end + pd.Timedelta(minutes=30):
            return False
        said = self.judge(day, self.seen(day)) | {"written": stamp(self.now())}
        self.live.write_text(json.dumps(known | {name: said}, indent=1) + "\n")
        return True

    def close_before(self, day):
        """
        Look up the official close before a session. It appears hours late, until then the contract fills the gap.

        :param day: session date
        :return: index level
        """
        last = self.sources.close[:market.before(day)]
        missed = prices.move(self.sources.line, market.closing(last.index[-1]), market.window(day)[0])
        return round(float(last.iloc[-1]) * (1 + missed / 100), 2)

    def result(self, day):
        """
        Look up how a session ended.

        :param day: session date
        :return: official change of the Nasdaq 100 in percent, or None
        """
        change = 100 * self.sources.close.pct_change()
        return round(float(change[day]), 2) if day in change.index else None

    def record(self):
        """
        Compare the forecasts of all finished sessions with the real close.

        :return: list of dicts with day, chance, edges, change and live, whether it was written down in advance
        """
        with self.lock:
            replays, live, out = saved(self.replays), saved(self.live) | self.sources.written, []
            for day in self.days():
                change, name = self.result(day), f"{day:%Y-%m-%d}"
                if change is None:
                    continue
                if name not in replays | live:
                    replays[name] = self.judge(day, self.seen(day))
                said = (replays | live)[name]
                out.append({
                    "day": name, "chance": said["chance"], "edges": said["edges"], "change": change, "live": name in live,
                })
            self.replays.write_text(json.dumps(replays))
        return out

    def overview(self):
        """
        Collect what the web page shows besides a single session.

        :return: dict with the finished sessions, the coming session and the long tests
        """
        return {
            "sessions": self.record(), "coming": f"{self.days()[-1]:%Y-%m-%d}",
            "tests": json.loads((FIGURES / "results.json").read_text()),
            "trades": json.loads((FIGURES / "trades.json").read_text()),
        }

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
            move = prices.move(self.sources.line, time, later) if later <= self.now() else None
            broad = 1 if re.search(SHARES, typical["title"], re.IGNORECASE) else 0.2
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
        Tell where prices stand now, compared with the last close of the Nasdaq.

        :return: dict with the time and the moves of the Nasdaq and the other markets in percent, or None
        """
        mids, start = self.sources.tick(), market.window(self.days()[-1])[0]
        if not mids:
            return None
        lines = {"Nasdaq 100": (prices.NASDAQ, self.sources.line)}
        lines |= {name: (coin, self.sources.others[name]) for name, coin in OTHERS.items()}
        moves = {name: round(100 * (mids[coin] / prices.at(line, start) - 1), 3) for name, (coin, line) in lines.items()}
        return {"time": stamp(self.now()), "move": moves.pop("Nasdaq 100"), "others": moves}

    def show(self, day):
        """
        Collect everything the web page shows for one session.

        :param day: session date
        :return: dict
        """
        seen, name = self.seen(day), f"{day:%Y-%m-%d}"
        heard = seen if self.result(day) is not None else self.desk.night(self.sources.news, day, self.now())
        said = (saved(self.replays) | saved(self.live) | self.sources.written).get(name) or self.judge(day, seen)
        start, closing = market.window(day)[0], market.closing(day)
        until = closing if self.result(day) is None else pd.Timestamp(said["at"])
        return said | {
            "day": name, "close": self.close_before(day), "result": self.result(day),
            "start": stamp(start), "nine": stamp(market.window(day)[1]),
            "opening": stamp(market.opening(day)), "closing": stamp(closing),
            "price": [[stamp(when), round(move, 3)] for when, move in prices.path(self.sources.line, start, closing)],
            "others": {
                other: [round(move, 2) for _, move in prices.path(line, start, until)]
                for other, line in self.sources.others.items()
            },
            "stories": self.stories(heard), "events": self.events(day),
        }
