"""Weigh the stories of one session and turn them into a forecast."""

import json
from pathlib import Path

import pandas as pd

from heft import market
from heft.stories import Stories
from heft.tone import Tone, words

RULE = Path(__file__).parent / "rule.json"
FEWEST = 3  # stories needed before the scale says anything


def forecast(tones, rule):
    """
    Turn the tones of all stories into the chance that the Nasdaq rises.

    The rule is a straight line, so every story adds its own share and lifting
    one off the scale changes the forecast by exactly what the scale shows.

    :param tones: list with one tone per story
    :param rule: dict with base, the chance on a day with neutral news, and slope
    :return: chance between 0.05 and 0.95
    """
    if len(tones) < FEWEST:
        return rule["base"]
    return min(0.95, max(0.05, rule["base"] + rule["slope"] * sum(tones) / len(tones)))


class Scale:
    """Reads headlines, merges repeats and gives every story its tone."""

    def __init__(self):
        """Load both language models and the learned rule."""
        self.tone, self.stories = Tone(), Stories()
        self.rule = json.loads(RULE.read_text())

    def weigh(self, news):
        """
        Judge the headlines of one session.

        :param news: DataFrame with the columns time, source, title and url, oldest first
        :return: the same DataFrame with the columns tone and story
        """
        if news.empty:
            return news.assign(tone=[], story=[])
        titles = news["title"].tolist()
        return news.assign(tone=self.tone(titles), story=self.stories(titles))

    def session(self, news, day):
        """
        Weigh the news that came out between the last close and the opening of a session.

        :param news: DataFrame of headlines
        :param day: session date
        :return: tuple of the weighed headlines and the chance that the Nasdaq rises
        """
        start, end = market.window(day)
        seen = self.weigh(news[(news["time"] > start) & (news["time"] <= end)])
        return seen, forecast(seen.groupby("story")["tone"].mean().tolist(), self.rule)


def reasons(title):
    """
    Name the words that made a headline point up or down.

    :param title: headline
    :return: list of words
    """
    up, down = words(title)
    return list(dict.fromkeys(word.lower() for word in up + down))


def rows(seen):
    """
    Turn weighed headlines into rows for the web page.

    :param seen: result of :meth:`Scale.weigh`
    :return: list of dicts, one per headline
    """
    return [
        {
            "time": f"{pd.Timestamp(row.time):%Y-%m-%dT%H:%M:%SZ}", "source": row.source, "title": row.title,
            "url": row.url, "tone": round(float(row.tone), 3), "story": int(row.story),
            "words": reasons(row.title),
        }
        for row in seen.itertuples()
    ]
