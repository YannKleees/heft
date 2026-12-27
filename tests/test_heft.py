"""Checks of the rules that the forecast and the web page rely on."""

import json
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

import evaluate
import trade
from heft import forecast, market, news, prices
from heft.desk import Desk
from heft.sessions import Sessions
from heft.sources import OTHERS, Sources
from heft.tone import Tone, words

LEVELS = np.linspace(0.01, 0.99, 99)
RULE = {
    "news": 0.3, "weights": [0, 0.1, 0.2, 0.1, 0.1], "hours": [0.04] * 9 + [1 / 7] * 7 + [0.04] * 8 + [0.01],
    "levels": list(LEVELS), "shape": list(LEVELS * 4 - 2),
}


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
    ("Stocks rise as oil falls", 1, 1), ("China stocks erase rally", 0, 1),
    ("Dow pares losses", 1, 0), ("Apple holds an event", 0, 0),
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


def test_only_published_swings_are_used():
    days = pd.DatetimeIndex(["2026-12-22", "2026-12-23", "2026-12-24"])
    fear, swings = pd.Series([10.0, 20.0, 30.0], days) * np.sqrt(252), pd.Series([1.0, 2.0, 6.0], days)
    known = np.exp(forecast.facts(swings, fear, pd.DatetimeIndex(["2026-12-24", "2026-12-28"])))
    assert known.loc["2026-12-28"].tolist() == pytest.approx([6, 3, 3, 400])
    assert known.loc["2026-12-24"].tolist() == pytest.approx([2, 1.5, 1.5, 100])
    assert evaluate.usual(fear, pd.DatetimeIndex(["2026-12-28"])).iloc[0] == pytest.approx(20)


def test_swings_count_only_the_session():
    times = pd.date_range("2026-12-22 14:00", periods=9, freq="h", tz="UTC") + pd.Timedelta(hours=1)
    bars = pd.DataFrame({"open": 100.0, "high": 101.0, "low": 99.0, "close": 100.0}, times)
    bars.iloc[7:, 1] = 200.0  # after the close
    assert prices.daily(bars)["high"].tolist() == [101.0]


def test_simple_ranges_follow_the_price_before_the_opening():
    days = pd.date_range("2026-01-01", periods=20)
    df = pd.DataFrame({"gap": 1.0, "rest": np.linspace(-1, 1, 20), "index": 1.0, "recent": 2.0}, days)
    for one in evaluate.simple(df, df).values():
        assert ((one["low"] + one["high"]) / 2).to_numpy() == pytest.approx(1.0)


@pytest.fixture
def sessions(tmp_path):
    """Sessions with made-up prices and no news, ready to forecast 28 December 2026."""
    times = pd.date_range("2026-12-10", "2026-12-28 21:00", freq="15min", tz="UTC")
    days = market.sessions("2026-11-02", "2026-12-24")
    headlines = pd.DataFrame({"time": times[:0], "source": "", "title": "", "url": "", "story": 0, "tone": 0.0})
    sources = SimpleNamespace(
        line=pd.Series(np.linspace(100, 110, len(times)), times), others={}, agenda=[], written={}, news=headlines,
        close=pd.Series(np.linspace(25000, 26000, len(days)), days), fear=pd.Series(20.0, days),
        swings=pd.Series(1.0, days),
    )
    desk = SimpleNamespace(night=lambda news, day, until=None: news)
    return Sessions(sources, desk, RULE, tmp_path / "replays.json", tmp_path / "live.json")


def test_forecast_is_written_once_and_only_before_the_opening(sessions):
    day = pd.Timestamp("2026-12-28")
    for clock, written in (("13:59", False), ("14:01", True), ("14:20", False), ("14:31", False)):
        sessions.now = lambda clock=clock: utc(f"2026-12-28 {clock}")
        assert sessions.write_down(day) is written
    assert json.loads(sessions.live.read_text())["2026-12-28"]["written"] == "2026-12-28T14:01:00Z"


def test_late_forecast_is_not_written(sessions):
    sessions.now = lambda: utc("2026-12-28 14:30")
    assert not sessions.write_down(pd.Timestamp("2026-12-28"))


def test_forecast_ignores_prices_after_nine(sessions):
    day = pd.Timestamp("2026-12-28")
    sessions.now = lambda: utc("2026-12-28 20:00")
    before = sessions.judge(day, sessions.seen(day))
    sessions.sources.line[utc("2026-12-28 14:01"):] = 500
    assert sessions.judge(day, sessions.seen(day)) == before


def test_missing_official_close_is_filled_with_the_contract(sessions):
    day = pd.Timestamp("2026-12-28")
    assert sessions.close_before(day) == 26000
    sessions.sources.close = sessions.sources.close[:"2026-12-23"]
    known, line = sessions.sources.close.iloc[-1], sessions.sources.line
    moved = prices.at(line, utc("2026-12-24 18:00")) / prices.at(line, utc("2026-12-23 21:00"))
    assert sessions.close_before(day) == pytest.approx(known * moved, abs=0.01)


def test_page_gets_everything_it_draws(sessions):
    sessions.now = lambda: utc("2026-12-27 12:00")
    shown = sessions.show(sessions.days()[-1])
    assert shown["day"] == "2026-12-28"
    assert shown["result"] is None
    assert shown["price"][0] == ["2026-12-24T18:00:00Z", 0.0]


def test_newest_price_is_compared_with_the_last_close(sessions):
    sessions.now = lambda: utc("2026-12-28 16:00")
    line = sessions.sources.line
    sessions.sources.others = dict.fromkeys(OTHERS, line)
    start = prices.at(line, utc("2026-12-24 18:00"))
    sessions.sources.tick = lambda: dict.fromkeys([prices.NASDAQ, *OTHERS.values()], start * 1.01)
    tick = sessions.tick()
    assert tick["move"] == pytest.approx(1)
    assert set(tick["others"]) == set(OTHERS)
    sessions.sources.tick = dict
    assert sessions.tick() is None


def test_many_viewers_ask_the_price_source_once(monkeypatch):
    asked = []
    monkeypatch.setattr(prices, "newest", lambda: asked.append(1) or {"a": 1.0})
    sources = Sources()
    assert [sources.tick() for _ in range(5)] == [{"a": 1.0}] * 5
    assert len(asked) == 1


def test_range_narrows_during_a_session():
    days = pd.date_range("2026-06-01", periods=60)
    df = pd.DataFrame({"change": 0.0} | dict.fromkeys(evaluate.KNOWN, 0.0), days)
    walk = np.random.default_rng(0).normal(size=(60, 8)).cumsum(axis=1) / 3
    moves = pd.DataFrame(walk, days, [str(hour) for hour in range(9, 17)])
    scores = evaluate.updates(df, moves, RULE)
    widths = [scores[f"{hour}:00"]["Heft"]["width"] for hour in range(10, 16)]
    assert widths == sorted(widths, reverse=True)


def test_every_headline_is_read_once():
    tone, asked = Tone.__new__(Tone), []
    tone.known, tone.judge = {}, lambda titles: asked.append(titles) or [float(len(title)) for title in titles]
    assert tone(["a", "bb", "a"]).tolist() == [1, 2, 1]
    assert tone(["bb", "ccc"]).tolist() == [2, 3]
    assert asked == [["a", "bb"], ["ccc"]]


def test_path_agrees_with_single_lookups(sessions):
    line, start, end = sessions.sources.line, utc("2026-12-24 18:05"), utc("2026-12-28 14:00")
    way = prices.path(line, start, end)
    assert way[0] == (start, 0.0)
    assert way[1:] == [(when, pytest.approx(prices.move(line, start, when))) for when, _ in way[1:]]
    assert way[-1][0] == end


def test_agent_cannot_see_the_future():
    days, rng = pd.date_range("2020-01-01", periods=600), np.random.default_rng(0)
    mornings = pd.DataFrame({"chance": rng.random(600), "tone": 0.0, "spread": 1 + rng.random(600), "recent": 1.0}, days)
    outcomes = pd.DataFrame(rng.normal(size=(600, 2)), days, ["day", "night"])
    returns, choices = trade.simulate(mornings, outcomes)
    changed, future = mornings.copy(), outcomes.copy()
    changed.iloc[400:], future.iloc[400:] = 0.9, 5.0
    again, others = trade.simulate(changed, future)
    pd.testing.assert_frame_equal(returns[:400], again[:400])
    assert choices[:401] == others[:401]
    assert choices[401:] != others[401:]


def test_every_trade_costs_money():
    days = pd.date_range("2020-01-01", periods=3)
    mornings = pd.DataFrame({"chance": [0.9, 0.1, 0.9], "tone": 0.0, "spread": 1.0, "recent": 1.0}, days)
    returns, _ = trade.simulate(mornings, pd.DataFrame({"day": 0.0, "night": 0.0}, days), cost=0.02)
    assert returns["Buy and hold"].tolist() == pytest.approx([-0.02, 0, 0])
    assert returns["Heft's direction"].tolist() == pytest.approx([-0.04] * 3)


def test_coverage_tests_notice_bad_ranges():
    rng = np.random.default_rng(1)
    good = evaluate.coverage(pd.Series(rng.random(2000) < 0.8))
    assert min(good.values()) > 0.05
    assert evaluate.coverage(pd.Series(rng.random(2000) < 0.7))["as frequent as promised"] < 0.001
    clustered = pd.Series(np.tile([False] * 20 + [True] * 80, 20))
    assert evaluate.coverage(clustered)["as frequent as promised"] == 1
    assert evaluate.coverage(clustered)["independent"] < 0.001
