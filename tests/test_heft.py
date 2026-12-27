"""Checks of the rules that the forecast and the web page rely on."""

import json

import numpy as np
import pandas as pd
import pytest

import evaluate
from heft import forecast, market, news, prices
from heft.desk import Desk
from heft.tone import words

LEVELS = np.linspace(0.01, 0.99, 99)
RULE = {"news": 0.3, "hours": [0.04] * 9 + [1 / 7] * 7 + [0.04] * 8 + [0.01], "levels": list(LEVELS), "shape": list(LEVELS * 4 - 2)}


def utc(text):
    return pd.Timestamp(text, tz="UTC")


def test_few_stories_do_not_move_the_forecast():
    assert forecast.shift([1.0, 1.0], RULE) == 0
    assert forecast.shift([1.0, 0.0, 0.5], RULE) == pytest.approx(0.15)


def test_chance_and_range_tell_the_same_story():
    for middle in (-0.8, -0.1, 0.0, 0.4, 1.1):
        chance = forecast.chance(middle, 1.2, RULE)
        assert (chance > 0.5) == (forecast.edges(middle, 1.2, RULE)[2] > 1e-9)


def test_range_covers_eight_of_ten():
    low, *_, high = forecast.edges(0, 1, RULE)
    draws = np.interp(np.random.default_rng(0).random(20000), RULE["levels"], RULE["shape"])
    assert ((low < draws) & (draws < high)).mean() == pytest.approx(0.8, abs=0.01)


def test_uncertainty_grows_and_a_session_counts_as_one():
    start, end = utc("2026-12-22 14:00"), utc("2026-12-22 21:00")
    wide = forecast.width(start, pd.date_range(start, end, periods=8), RULE)
    assert wide[0] == 0
    assert (np.diff(wide) > 0).all()
    assert wide[-1] == pytest.approx(1)


def test_price_lookup_never_sees_the_future():
    line = pd.Series([1.0, 2.0], pd.to_datetime(["2026-12-22 14:00", "2026-12-22 14:15"], utc=True))
    assert prices.at(line, utc("2026-12-22 14:14:59")) == 1.0


@pytest.mark.parametrize(("title", "up", "down"), [
    ("Stocks rise as oil falls", 1, 1), ("China stocks erase rally", 0, 1), ("Dow pares losses", 1, 0), ("Apple holds an event", 0, 0),
])
def test_words(title, up, down):
    assert [len(found) for found in words(title)] == [up, down]


def test_window_starts_at_an_early_close():
    assert market.window(pd.Timestamp("2026-12-28")) == (utc("2026-12-24 18:00"), utc("2026-12-28 14:00"))
    assert [day.day for day in market.sessions("2026-12-23", "2026-12-28")] == [23, 24, 28]


def test_news_after_the_cutoff_is_ignored():
    desk = Desk.__new__(Desk)
    desk.tone, desk.stories = lambda titles: [1.0] * len(titles), lambda titles: list(range(len(titles)))
    times = pd.to_datetime(["2026-12-24 17:59", "2026-12-25 10:00", "2026-12-28 14:00", "2026-12-28 14:01"], utc=True)
    df = pd.DataFrame({"time": times, "source": "", "title": "Stocks rise", "url": ""})
    assert desk.night(df, pd.Timestamp("2026-12-28"))["time"].tolist() == list(times[1:3])


def test_feed_text_is_cleaned():
    assert news.words_only("<b>S&amp;P 500</b>\n rises") == "S&P 500 rises"


def test_simple_ranges_are_scored_fairly():
    days = pd.date_range("2026-01-01", periods=10)
    df = pd.DataFrame({"gap": 0.0, "change": [0.5] * 8 + [2.0, -3.0], "day": 1.0}, days)
    said = pd.DataFrame({"low": -1.0, "high": 1.0, "inner low": -0.4, "inner high": 0.4}, days)
    others = {"same range every day": pd.DataFrame({"low": -3.0, "high": 3.0}, days)}
    scores = evaluate.ranges(df, said, others)
    assert scores["Heft"]["inside"][0] == 0.8
    assert scores["Heft"]["penalty"][0] == pytest.approx(2 + 10 * (1 + 2) / 10)
    assert scores["same range every day"]["penalty"][0] == 6


def test_published_numbers_match_the_saved_sessions():
    saved = json.loads(evaluate.OUT.read_text())["range"]
    for name, path in (("2010 to 2020", evaluate.PAST), ("2026", evaluate.RECENT)):
        df = pd.read_csv(path, index_col=0, parse_dates=True)
        assert saved[name]["sessions"] == len(df["2010":])


def test_volatility_is_only_used_once_published():
    days = pd.DatetimeIndex(["2026-12-22", "2026-12-23", "2026-12-24"])
    fear = pd.Series([10.0, 20.0, 30.0], days) * np.sqrt(252)
    assert evaluate.usual(fear, pd.DatetimeIndex(["2026-12-28"])).iloc[0] == pytest.approx(20)


def test_simple_ranges_follow_the_price_before_the_opening():
    days = pd.date_range("2026-01-01", periods=20)
    df = pd.DataFrame({"gap": 1.0, "rest": np.linspace(-1, 1, 20), "day": 1.0, "swings": 2.0}, days)
    for one in evaluate.simple(df, df).values():
        assert ((one["low"] + one["high"]) / 2).to_numpy() == pytest.approx(1.0)
