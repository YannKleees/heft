"""Finance headlines of the last weeks and of this minute."""

import json
import time
import urllib.request
from pathlib import Path

import pandas as pd

CACHE = Path(__file__).parent.parent / ".cache"
ARCHIVE = (
    "https://huggingface.co/datasets/amarharolikar/financial-news-headlines-daily"
    "/resolve/main/news_headlines.parquet"
)
LIVE = "https://api.tigzig.com/v1/news?limit=500&category={}&since={}"
TOPICS = ["us_markets", "global_fin", "central_bank", "commodities", "ai_tech", "world", "tech"]
MARKET = r"\b(?:stocks|shares|wall st(?:reet)?|s&p|nasdaq|dow|futures|equities|global markets)\b"


def tidy(df):
    """
    Keep market headlines from the chosen topics and drop outlet names from titles.

    :param df: DataFrame with the columns published_utc, source, category, title and url
    :return: DataFrame with the columns time, source, title and url, oldest first
    """
    df = df[df["category"].isin(TOPICS) & df["title"].str.contains(MARKET, case=False)]
    time_utc = pd.to_datetime(df["published_utc"], utc=True, format="ISO8601")
    df = pd.DataFrame({"time": time_utc, "source": df["source"], "title": df["title"], "url": df["url"]})
    df["title"] = df["title"].str.replace(r"\s+-\s+[^-]{2,40}$", "", regex=True)
    df = df[df["title"].str.len().between(20, 200)]
    return df.sort_values("time").drop_duplicates(["title", "source"]).reset_index(drop=True)


def archive():
    """
    Load the headline archive, refreshed when the local copy is older than 12 hours.

    :return: tidy DataFrame
    """
    path = CACHE / "news.parquet"
    if not path.exists() or time.time() - path.stat().st_mtime > 12 * 3600:
        CACHE.mkdir(exist_ok=True)
        urllib.request.urlretrieve(ARCHIVE, path)
    return tidy(pd.read_parquet(path))


def live(since):
    """
    Load the headlines that came out after a moment.

    :param since: time in UTC
    :return: tidy DataFrame
    """
    with urllib.request.urlopen(LIVE.format(",".join(TOPICS), f"{since:%Y-%m-%dT%H:%M:%SZ}"), timeout=30) as res:
        items = json.load(res)["items"]
    columns = ["published_utc", "source", "category", "title", "url"]
    return tidy(pd.DataFrame(items, columns=columns))
