"""Save the dashboard as a static page that needs no server. ``python export.py`` writes it to ``site``."""

import json
import shutil
from pathlib import Path

from app import ROOT, tests
from heft import market, prices
from heft.desk import Desk
from heft.pick import Reader
from heft.sessions import available, stamp
from heft.sources import COINS, Sources

SITE = ROOT / "site"


def main():
    """Copy the page and save one file for every index or stock."""
    sources, desk = Sources(), Desk()
    sources.refresh()
    every = available(sources, desk)

    shutil.rmtree(SITE, ignore_errors=True)
    shutil.copytree(ROOT / "web", SITE, ignore=shutil.ignore_patterns("server.js"))
    page = Path(SITE / "index.html")
    page.write_text(page.read_text().replace("server.js", "demo.js"))
    (SITE / "data").mkdir()

    def save(name, content):
        (SITE / f"data/{name}.json").write_text(json.dumps(content, separators=(",", ":")))

    try:
        reader = Reader()
    except Exception as error:  # noqa: BLE001, the page also works without it
        reader = None
        print("No headline is picked:", error)
    markets, exported = {}, None
    for asset, one in every.items():
        exported = exported or stamp(one.now())
        shown = {f"{day:%Y-%m-%d}": one.show(day) | {"exported": exported} for day in one.days()}
        coming = shown[max(shown)]
        coming["top"] = reader.pick(one.name, coming["stories"]) if reader else None
        for day, session in shown.items():
            markets.setdefault(day, {}).update(session.pop("others"))
        save(asset, {"record": one.overview(), "sessions": shown})
    save("markets", markets)
    start = market.window(one.days()[-1])[0]
    contracts = {
        name: (coin, prices.at(sources.line(coin), start)) for name, coin in COINS.items() if coin in sources.candles
    }
    names = {asset: one.name for asset, one in every.items()}
    closes = {asset: one.close_before(one.days()[-1]) for asset, one in every.items()}
    limits = {asset: one.limits() for asset, one in every.items()}
    save("record", {"exported": exported, "assets": names, "closes": closes, "limits": limits, "contracts": contracts} | tests())
    print(f"Saved {len(every)} files with {len(markets)} sessions in {SITE}")


if __name__ == "__main__":
    main()
