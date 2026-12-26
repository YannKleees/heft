"""Checks of the rules that the forecast and the web page rely on."""

import pandas as pd
import pytest

from heft import market, scale
from heft.tone import words

RULE = {"base": 0.54, "slope": 0.36}


def test_quiet_night_gives_the_usual_chance():
    assert scale.forecast([], RULE) == scale.forecast([1.0, 1.0], RULE) == 0.54


def test_every_story_adds_its_own_share():
    tones = [0.9, -0.4, 0.1, -0.2]
    shares = [RULE["slope"] * tone / len(tones) for tone in tones]
    assert scale.forecast(tones, RULE) == pytest.approx(RULE["base"] + sum(shares))


def test_forecast_never_claims_certainty():
    assert scale.forecast([1.0] * 9, {"base": 0.9, "slope": 5}) == 0.95
    assert scale.forecast([-1.0] * 9, RULE | {"slope": 5}) == 0.05


@pytest.mark.parametrize(("title", "up", "down"), [
    ("Stocks rise as oil falls", 1, 1),
    ("China stocks erase rally", 0, 1),
    ("Dow pares losses", 1, 0),
    ("Apple holds an event", 0, 0),
])
def test_words(title, up, down):
    assert [len(found) for found in words(title)] == [up, down]


def test_window_ends_before_the_opening_bell():
    start, end = market.window(pd.Timestamp("2026-12-28"))
    assert start == pd.Timestamp("2026-12-24 21:00", tz="UTC")
    assert end == pd.Timestamp("2026-12-28 14:00", tz="UTC")


def test_holidays_are_no_sessions():
    days = market.sessions("2026-12-23", "2026-12-28")
    assert [day.day for day in days] == [23, 24, 28]


def test_news_after_the_cutoff_is_ignored():
    heft = scale.Scale.__new__(scale.Scale)
    heft.rule, heft.tone, heft.stories = RULE, lambda titles: [1.0] * len(titles), lambda titles: list(range(len(titles)))
    times = pd.to_datetime(["2026-12-24 20:59", "2026-12-25 10:00", "2026-12-28 14:00", "2026-12-28 14:01"], utc=True)
    news = pd.DataFrame({"time": times, "source": "", "title": "Stocks rise", "url": ""})
    seen, _ = heft.session(news, pd.Timestamp("2026-12-28"))
    assert seen["time"].tolist() == list(times[1:3])
