"""Save the dashboard as a static page that needs no server. ``python export.py`` writes it to ``site``."""

import json
import shutil
from pathlib import Path

from app import ROOT
from heft import forecast, market, prices
from heft.desk import Desk
from heft.sessions import Sessions, stamp
from heft.sources import OTHERS, Sources

SITE = ROOT / "site"


def main():
    """Copy the page and save every session as one file."""
    sources = Sources()
    sources.refresh()
    sessions = Sessions(sources, Desk(), forecast.load())
    record, start = sessions.overview(), market.window(sessions.days()[-1])[0]
    coins = {"Nasdaq 100": (prices.NASDAQ, sources.line)} | {name: (OTHERS[name], sources.others[name]) for name in OTHERS}
    record["contracts"] = {name: (coin, prices.at(line, start)) for name, (coin, line) in coins.items()}
    record["exported"] = stamp(sessions.now())

    shutil.rmtree(SITE, ignore_errors=True)
    shutil.copytree(ROOT / "web", SITE, ignore=shutil.ignore_patterns("server.js"))
    page = Path(SITE / "index.html")
    page.write_text(page.read_text().replace("server.js", "demo.js"))
    data = SITE / "data"
    data.mkdir()
    (data / "record.json").write_text(json.dumps(record, separators=(",", ":")))
    for day in sessions.days():
        shown = sessions.show(day) | {"exported": record["exported"]}
        (data / f"{day:%Y-%m-%d}.json").write_text(json.dumps(shown, separators=(",", ":")))
    print(f"Saved {len(sessions.days())} sessions in {SITE}")


if __name__ == "__main__":
    main()
