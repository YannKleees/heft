"""Draw the charts of the report from the saved test results. Needs matplotlib."""

import json
from pathlib import Path

import matplotlib.pyplot as plt
from matplotlib.ticker import MultipleLocator

FIGURES = Path(__file__).parent / "figures"
INK, SOFT, LINE, GREY, PINK = "#161616", "#5e5c58", "#e0ded9", "#a19e98", "#a3176f"
PAST, LIVE = "2010 to 2023", "2026"
NAMES = {
    "AAPL": "Apple", "AMD": "AMD", "AMZN": "Amazon", "AVGO": "Broadcom", "BA": "Boeing", "BAC": "Bank of America",
    "CAT": "Caterpillar", "COST": "Costco", "DIS": "Disney", "FB": "Meta", "GE": "General Electric", "GOOGL": "Alphabet",
    "GS": "Goldman Sachs", "IBM": "IBM", "INTC": "Intel", "JPM": "JPMorgan", "KO": "Coca-Cola", "LLY": "Eli Lilly",
    "MSFT": "Microsoft", "MU": "Micron", "NFLX": "Netflix", "NVDA": "Nvidia", "ORCL": "Oracle", "PFE": "Pfizer",
    "TSLA": "Tesla", "TSM": "TSMC", "WMT": "Walmart", "XOM": "Exxon Mobil",
}

plt.rcParams.update({
    "font.family": ["Inter", "DejaVu Sans"], "font.size": 13, "text.color": INK, "axes.labelcolor": SOFT,
    "xtick.color": SOFT, "ytick.color": SOFT, "axes.edgecolor": LINE, "axes.spines.top": False,
    "axes.spines.right": False, "axes.spines.left": False, "xtick.major.size": 0, "ytick.major.size": 0,
    "axes.titlesize": 13, "axes.titlelocation": "left", "axes.titlepad": 12, "savefig.facecolor": "white",
})


def save(fig, name, title):
    """
    Add the title and save a chart.

    :param fig: chart
    :param name: name of the file without ending
    :param title: what the chart shows
    """
    fig.suptitle(title, x=0.02, ha="left", fontsize=17, fontweight="semibold")
    fig.savefig(FIGURES / f"{name}.png", dpi=160)
    plt.close(fig)


def dots(ax, x, values, color):
    """
    Draw means with their 95% intervals.

    :param ax: axes
    :param x: positions
    :param values: list of mean, lower and upper end
    :param color: colour of the dots
    """
    mean, low, high = zip(*values, strict=True)
    ax.vlines(x, low, high, color=color, lw=2)
    ax.plot(x, mean, "o", color=color, ms=9, mec="white", mew=1.5)


def saved(res):
    """
    Compare Heft with the simple rules.

    :param res: results for stocks
    """
    names = {
        "recent price swings and the overnight move": "Recent swings and\novernight move",
        "recent price swings": "Recent price swings",
        "volatility index, scaled": "Volatility index, scaled",
        "same range every day": "Same range every day",
    }
    fig, axes = plt.subplots(1, 2, figsize=(10, 4.4), sharex=True, sharey=True, layout="constrained")
    for ax, time in zip(axes, (PAST, LIVE), strict=True):
        ours = res[time]["Heft"]["penalty"][0]
        for y, name in enumerate(names):
            mean, low, high = (100 * v / ours for v in res[time][name]["penalty saved by Heft"])
            ax.hlines(y, low, high, color=PINK, lw=2)
            ax.plot(mean, y, "o", color=PINK, ms=9, mec="white", mew=1.5)
            ax.annotate(f"{mean:.1f}%", (high, y), (10, 0), textcoords="offset points", va="center")
        ax.axvline(0, color=INK, lw=1)
        ax.set(title=time, yticks=range(4), yticklabels=names.values(), ylim=(3.5, -0.5), xlim=(-1, 35))
        ax.xaxis.set_major_formatter("{x:.0f}%")
        ax.grid(axis="x", color=LINE, lw=0.8)
        ax.set_axisbelow(True)
    fig.supxlabel("Extra penalty of the simple rule compared with Heft", fontsize=13, color=SOFT)
    save(fig, "chart-rules", "On average every simple rule has a higher penalty than Heft")


def years(res):
    """
    Show how often the range held in each year.

    :param res: results for stocks
    """
    held = {year: 100 * part for year, part in res[PAST]["inside by year"].items()}
    fig, ax = plt.subplots(figsize=(10, 4.4), layout="constrained")
    ax.axhline(80, color=INK, lw=1)
    ax.plot(held.keys(), held.values(), "-o", color=PINK, lw=2, ms=8, mec="white", mew=1.5)
    for year in (min(held, key=held.get), max(held, key=held.get)):
        up = held[year] > 80
        place = (0, 10 if up else -20)
        ax.annotate(f"{held[year]:.0f}%", (year, held[year]), place, textcoords="offset points", ha="center")
    ax.text(1.01, 80, "Promised: 80%", transform=ax.get_yaxis_transform(), va="center")
    ax.set(ylim=(70, 90), ylabel="Closes inside the range")
    ax.yaxis.set_major_locator(MultipleLocator(5))
    ax.yaxis.set_major_formatter("{x:.0f}%")
    ax.grid(axis="y", color=LINE, lw=0.8)
    save(fig, "chart-years", "The range held between 77% and 83% of closes in every year")


def nights(res):
    """
    Show how often the range held after small and large overnight moves.

    :param res: results for stocks
    """
    sizes = res[PAST]["by size of the overnight move, 1 is a usual day"]
    fig, ax = plt.subplots(figsize=(10, 4.4), layout="constrained")
    ax.axhline(80, color=INK, lw=1)
    dots(ax, range(4), [[100 * v for v in one["inside"]] for one in sizes.values()], PINK)
    for x, one in enumerate(sizes.values()):
        mean = 100 * one["inside"][0]
        ax.annotate(f"{mean:.0f}%", (x, mean), (12, 0), textcoords="offset points", va="center")
    ax.text(1.01, 80, "Promised: 80%", transform=ax.get_yaxis_transform(), va="center")
    labels = [f"{name}\n{one['stock days']:,} stock days" for name, one in sizes.items()]
    ax.set(xticks=range(4), xticklabels=labels, xlim=(-0.5, 3.5), ylim=(70, 90), ylabel="Closes inside the range")
    ax.set_xlabel("Size of the overnight move, 1 is a usual day", labelpad=10)
    ax.yaxis.set_major_locator(MultipleLocator(5))
    ax.yaxis.set_major_formatter("{x:.0f}%")
    ax.grid(axis="y", color=LINE, lw=0.8)
    save(fig, "chart-nights", "The range also holds after very large overnight moves")


def session(res):
    """
    Compare the range that follows the price during a session with one that shrinks evenly.

    :param res: results for stocks
    """
    hours = {hour: one for hour, one in res["during the session, 2026"].items() if ":" in hour}
    fig, ax = plt.subplots(figsize=(10, 4.4), layout="constrained")
    for name, label, color, up in (("shrinking evenly", "Shrinking evenly", GREY, 1), ("Heft", "Heft", PINK, -1)):
        values = [one[name]["penalty"][0] for one in hours.values()]
        ax.plot(hours.keys(), values, "-o", color=color, lw=2, ms=8, mec="white", mew=1.5)
        side = "left" if up > 0 else "right"
        ax.annotate(label, (2, values[2]), (10 * up, 14 * up), textcoords="offset points", ha=side, va="center")
    ax.set(xlim=(-0.2, 5.2), ylim=(0, None), xlabel="Time in New York", ylabel="Penalty, lower is better")
    ax.grid(axis="y", color=LINE, lw=0.8)
    save(fig, "chart-session", "During the session Heft beats a range that shrinks evenly")


def companies(res):
    """
    Show for each company how often it moves a lot overnight and how often the range held.

    :param res: results for stocks
    """
    often = sorted(res[PAST]["overnight moves above 3 percent by stock"].items(), key=lambda one: one[1])
    fig, ax = plt.subplots(figsize=(10, 7.6), layout="constrained")
    bars = ax.barh([NAMES[stock] for stock, _ in often], [100 * part for _, part in often], color=PINK, height=0.62)
    ax.bar_label(bars, fmt="%.1f%%", padding=6, color=INK, fontsize=12)
    ax.set(xlim=(0, 10.5), xticks=[], xlabel="Share of nights with a move of more than 3%, 2010 to 2023")
    ax.spines["bottom"].set_visible(False)
    ax.margins(y=0.01)
    save(fig, "chart-usual", "A 3% move overnight is 14 times as frequent for Tesla as for Coca-Cola")

    held = sorted(res[PAST]["inside by stock"].items(), key=lambda one: one[1])
    fig, ax = plt.subplots(figsize=(10, 7.6), layout="constrained")
    ax.axvline(80, color=INK, lw=1)
    ax.plot([100 * part for _, part in held], [NAMES[stock] for stock, _ in held], "o", color=PINK, ms=9)
    ax.set(xlim=(70, 90), xlabel="Closes inside the range, 2010 to 2023. The line is the promised 80%.")
    ax.xaxis.set_major_locator(MultipleLocator(5))
    ax.xaxis.set_major_formatter("{x:.0f}%")
    ax.grid(color=LINE, lw=0.8)
    ax.set_axisbelow(True)
    ax.margins(y=0.03)
    save(fig, "chart-companies", "The range held between 75% and 83% for every company")


def swings(res):
    """
    Compare the swing that Heft expected with the real one.

    :param res: results for stocks
    """
    swing = res[PAST]["swing in ten groups from calm to wild"]
    fig, ax = plt.subplots(figsize=(10, 4.4), layout="constrained")
    ax.bar(range(1, 11), swing["real"], color=PINK, width=0.62, label="What happened")
    ax.hlines(swing["expected"], [x - 0.42 for x in range(1, 11)], [x + 0.42 for x in range(1, 11)],
              color=INK, lw=2.5, label="What Heft expected")
    ax.set_xticks(range(1, 11), ["1\ncalmest", *range(2, 10), "10\nwildest"])
    ax.set(ylabel="Usual swing after the opening")
    ax.yaxis.set_major_locator(MultipleLocator(1))
    ax.set_xlabel("All stock days in ten equal groups, sorted by what Heft expected")
    ax.yaxis.set_major_formatter("{x:.0f}%")
    ax.grid(axis="y", color=LINE, lw=0.8)
    ax.set_axisbelow(True)
    ax.legend(frameon=False, loc="upper left")
    save(fig, "chart-swings", "Days that Heft expects to be wild really are wilder")


def example(res):
    """
    Draw one finished session with the range from 9:00.

    :param res: results for stocks
    """
    one = res["example"]
    hours, moves = list(one["hours"]), list(one["hours"].values())
    fig, ax = plt.subplots(figsize=(10, 4.4), layout="constrained")
    ax.vlines(7, one["low"], one["high"], color="#ee96cb", lw=16)
    ax.plot(hours, moves, "-o", color=INK, lw=2, ms=7, mec="white", mew=1.5)
    for value, text in ((one["high"], "upper edge"), (one["close"], "close"), (one["low"], "lower edge")):
        ax.annotate(f"+{value:.0f}% {text}", (7, value), (18, 0), textcoords="offset points", va="center")
    ax.annotate(f"+{moves[0]:.0f}% at 9:00", (0, moves[0]), (0, -24), textcoords="offset points")
    ax.set(xlim=(-0.2, 8.4), ylim=(0, 45), xlabel="Time in New York", ylabel="Move since the last close")
    ax.yaxis.set_major_formatter("{x:.0f}%")
    ax.grid(axis="y", color=LINE, lw=0.8)
    save(fig, "chart-example", "Nvidia on 23 November 2026: the close landed inside the range")


def money():
    """Compare what trading on Heft would have earned with simply holding."""
    trades = json.loads((FIGURES / "trades.json").read_text())["2008 to 2020"]
    names = {"Heft's direction": "Follow Heft's direction", "Size by Heft's range": "Hold less on wild days",
             "Buy and hold": "Buy and hold"}
    earned = [trades[name]["return a year"] for name in names]
    fig, ax = plt.subplots(figsize=(10, 3.4), layout="constrained")
    bars = ax.barh(list(names.values()), earned, color=[PINK, PINK, GREY], height=0.55)
    ax.bar_label(bars, fmt="%+.1f%%", padding=6, color=INK)
    ax.axvline(0, color=INK, lw=1)
    ax.set(xlim=(-14, 17), xticks=[], xlabel="Return a year in a simulation with the Nasdaq 100, 2008 to 2020")
    ax.spines["bottom"].set_visible(False)
    save(fig, "chart-money", "Trading on Heft earned less than simply holding")


def main():
    """Draw all charts."""
    res = json.loads((FIGURES / "stocks.json").read_text())
    for chart in (saved, years, nights, session, companies, swings, example):
        chart(res)
    money()


if __name__ == "__main__":
    main()
