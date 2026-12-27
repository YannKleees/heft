"""The overnight news of one session, judged and grouped into stories."""

import numpy as np

from heft import market
from heft.stories import Stories
from heft.tone import Tone


class Desk:
    """Reads headlines, merges repeats and gives every story a tone."""

    def __init__(self):
        """Load both language models."""
        self.tone, self.stories = Tone(), Stories()

    def night(self, news, day, until=None):
        """
        Judge the headlines from the last close until 9:00 on the day of a session.

        :param news: DataFrame with the columns time, source, title and url, oldest first
        :param day: session date
        :param until: another end, to follow the news during a session
        :return: the headlines of that time with the columns tone and story
        """
        start, end = market.window(day)
        seen = news[(news["time"] > start) & (news["time"] <= (until or end))]
        titles = seen["title"].tolist()
        if not titles:
            return seen.assign(tone=np.zeros(0), story=0)
        return seen.assign(tone=self.tone(titles), story=self.stories(titles))
