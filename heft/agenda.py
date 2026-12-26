"""Scheduled US economic news of the week, from the public export of Forex Factory."""

import json
import urllib.request

import pandas as pd

from heft.news import AGENT, CACHE

URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json"


def refresh():
    """
    Add this week's important US events to the local copy.

    :return: dict with the covered days, from and until, and the list of events
    """
    path = CACHE / "agenda.json"
    known = json.loads(path.read_text()) if path.exists() else {"from": "9999", "until": "", "events": []}
    try:
        with urllib.request.urlopen(urllib.request.Request(URL, headers=AGENT), timeout=15) as res:
            week = json.load(res)
    except (OSError, ValueError):
        return known
    days = [one["date"][:10] for one in week]
    events = [
        {"time": f"{pd.Timestamp(one['date']).tz_convert('UTC'):%Y-%m-%dT%H:%M:%SZ}", "title": one["title"],
         "forecast": one["forecast"], "previous": one["previous"]}
        for one in week if one["country"] == "USD" and one["impact"] in {"High", "Medium"}
    ]
    known = {
        "from": min(known["from"], *days), "until": max(known["until"], *days),
        "events": [one for one in known["events"] if one["time"][:10] < min(days)] + events,
    }
    path.write_text(json.dumps(known))
    return known
