"""Save the dashboard as a static page that needs no server. ``python export.py`` writes it to ``site``."""

import json
import shutil
from pathlib import Path

from app import ROOT, tests
from heft import market, prices
from heft.assets import ASSETS
from heft.desk import Desk
from heft.sessions import Sessions, stamp
from heft.sources import COINS, Sources

SITE = ROOT / "site"


def main():
    """Copy the page and save one file for every index or stock."""
    sources, desk = Sources(), Desk()
    sources.refresh()
    every = {asset: Sessions(sources, desk, asset) for asset in ASSETS}

    shutil.rmtree(SITE, ignore_errors=True)
    shutil.copytree(ROOT / "web", SITE, ignore=shutil.ignore_patterns("server.js"))
    page = Path(SITE / "index.html")
    page.write_text(page.read_text().replace("server.js", "demo.js"))
    (SITE / "data").mkdir()

    def save(name, content):
        (SITE / f"data/{name}.json").write_text(json.dumps(content, separators=(",", ":")))

    markets, exported = {}, None
    for asset, one in every.items():
        exported = exported or stamp(one.now())
        shown = {f"{day:%Y-%m-%d}": one.show(day) | {"exported": exported} for day in one.days()}
        for day, session in shown.items():
            markets.setdefault(day, {}).update(session.pop("others"))
        save(asset, {"record": one.overview(), "sessions": shown})
    save("markets", markets)
    start = market.window(one.days()[-1])[0]
    contracts = {name: (coin, prices.at(sources.line(coin), start)) for name, coin in COINS.items()}
    names = {asset: one.name for asset, one in ASSETS.items()}
    save("record", {"exported": exported, "assets": names, "contracts": contracts} | tests())
    print(f"Saved {len(every)} files with {len(markets)} sessions in {SITE}")


if __name__ == "__main__":
    main()
