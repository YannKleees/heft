"""Finance headlines of the last weeks and of this minute."""

import html
import json
import re
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from xml.etree import ElementTree

import pandas as pd

from heft import download

CACHE = Path(__file__).parent.parent / ".cache"
ARCHIVE = (
    "https://huggingface.co/datasets/amarharolikar/financial-news-headlines-daily"
    "/resolve/main/news_headlines.parquet"
)
LIVE = "https://api.tigzig.com/v1/news?limit=500&category={}&since={}"
AGENT = {"User-Agent": "Heft/1.0 (student project)"}
FEEDS = [
    ("MarketWatch", "https://feeds.content.dowjones.io/public/rss/mw_topstories"),
    ("Wall Street Journal", "https://feeds.content.dowjones.io/public/rss/RSSMarketsMain"),
    ("Wall Street Journal", "https://feeds.content.dowjones.io/public/rss/WSJcomUSBusiness"),
    ("Financial Times", "https://www.ft.com/markets?format=rss"),
    ("Seeking Alpha", "https://seekingalpha.com/market_currents.xml"),
    ("Business Insider", "https://feeds.businessinsider.com/custom/all"),
    ("New York Times", "https://rss.nytimes.com/services/xml/rss/nyt/Business.xml"),
    ("BBC", "https://feeds.bbci.co.uk/news/business/rss.xml"),
    ("Fortune", "https://fortune.com/feed/"),
    ("Federal Reserve", "https://www.federalreserve.gov/feeds/press_all.xml"),
]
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
        try:
            path.write_bytes(download.read(ARCHIVE, 120))
        except OSError:
            if not path.exists():
                raise
    return tidy(pd.read_parquet(path))


def live(since):
    """
    Load the headlines that came out after a moment.

    :param since: time in UTC
    :return: tidy DataFrame
    """
    try:
        items = json.loads(download.read(LIVE.format(",".join(TOPICS), f"{since:%Y-%m-%dT%H:%M:%SZ}"), tries=2))["items"]
    except (OSError, ValueError, KeyError):
        items = []  # the feeds still deliver the newest headlines
    columns = ["published_utc", "source", "category", "title", "url"]
    return tidy(pd.DataFrame(items, columns=columns))


def words_only(text):
    """
    Clean a text from a feed.

    :param text: text that may contain tags, entities or line breaks
    :return: plain text on one line
    """
    return " ".join(re.sub(r"<[^>]+>", "", html.unescape(text or "")).split())


def read(feed):
    """
    Read one publisher feed. Only time, title and link are kept.

    :param feed: pair of publisher and address
    :return: list of rows, empty when the publisher does not answer
    """
    source, url = feed
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=15) as res:
            items = ElementTree.fromstring(res.read()).iter("item")
    except (OSError, ElementTree.ParseError):
        return []
    rows = [(one.findtext("pubDate"), source, words_only(one.findtext("title")), one.findtext("link")) for one in items]
    return [row for row in rows if row[0] and row[2]]


def collect():
    """
    Read all feeds at once and add what is new to the local collection.

    :return: tidy DataFrame of everything collected so far
    """
    path = CACHE / "collected.parquet"
    with ThreadPoolExecutor(len(FEEDS)) as pool:
        rows = [row for found in pool.map(read, FEEDS) for row in found]
    df = pd.DataFrame(rows, columns=["published_utc", "source", "title", "url"]).assign(category=TOPICS[0])
    df["published_utc"] = pd.to_datetime(df["published_utc"], utc=True, format="mixed").dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    if path.exists():
        df = pd.concat([pd.read_parquet(path), df]).drop_duplicates(["title", "source"])
    df = df[df["published_utc"] <= f"{pd.Timestamp.now('UTC'):%Y-%m-%dT%H:%M:%SZ}"]
    df.to_parquet(path)
    return tidy(df)
