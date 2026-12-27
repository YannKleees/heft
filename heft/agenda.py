"""Scheduled US economic news of the week, from the public export of Forex Factory."""

import json
import urllib.request

import pandas as pd

from heft import download
from heft.news import AGENT, CACHE

URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json"


def refresh():
    """
    Add this week's important US events to the local copy.

    :return: list of dicts with time and title, oldest first
    """
    path = CACHE / "agenda.json"
    known = json.loads(path.read_text()) if path.exists() else []
    try:
        week = json.loads(download.read(urllib.request.Request(URL, headers=AGENT), tries=2))
    except (OSError, ValueError):
        return known
    monday = min(one["date"][:10] for one in week)
    events = [
        {"time": f"{pd.Timestamp(one['date']).tz_convert('UTC'):%Y-%m-%dT%H:%M:%SZ}", "title": one["title"]}
        for one in week if one["country"] == "USD" and one["impact"] in {"High", "Medium"}
    ]
    known = [one for one in known if one["time"][:10] < monday] + events
    path.write_text(json.dumps(known))
    return known
