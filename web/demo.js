/* Where the page gets its data from in the demo without a server: saved forecasts, and live prices from the source. */

const source = (() => {
  // A GitHub job exports the newest forecasts every hour. The second address is a copy that can be older.
  const HOMES = [
    "https://raw.githubusercontent.com/YannKleees/heft/demo/",
    "https://cdn.jsdelivr.net/gh/YannKleees/heft@demo/",
    "",
  ];
  const iso = time => `${new Date(time).toISOString().slice(0, 19)}Z`;
  const saved = {};
  let home = null,
    contracts = null;

  const read = async (address, seconds = 15) => {
    const reply = await fetch(address, { cache: "no-cache", signal: AbortSignal.timeout(1000 * seconds) });
    if (!reply.ok) throw new Error(address);
    return reply.json();
  };

  /** Ask Hyperliquid for prices of the contracts. Some networks block it, then there is no answer. */
  async function hyperliquid(question, seconds = 6) {
    try {
      const reply = await fetch("https://api.hyperliquid.xyz/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(question),
        signal: AbortSignal.timeout(1000 * seconds),
      });
      return reply.ok ? await reply.json() : null;
    } catch {
      return null;
    }
  }

  /** Read the list of assets from the place with the newest forecasts. */
  async function assets() {
    const found = await Promise.all(HOMES.map(one => read(`${one}data/record.json`, one ? 4 : 15).catch(() => null)));
    const best = found.reduce(
      (best, one, i) => (one?.assets && (!found[best]?.assets || one.exported > found[best].exported) ? i : best),
      0,
    );
    if (!found[best]?.assets) throw new Error("No saved forecasts");
    home = HOMES[best];
    contracts = found[best].contracts;
    return found[best].assets;
  }

  /** Read the saved record and sessions of an asset. */
  async function record(asset) {
    const [shared, own, others] = await Promise.all(
      ["record", asset, "markets"].map(name => read(`${home}data/${name}.json`)),
    ).catch(async error => {
      await assets(); // the next try takes the place that answers
      throw error;
    });
    contracts = shared.contracts;
    saved[asset] = { sessions: own.sessions, name: shared.assets[asset], exported: shared.exported, others };
    return { ...own.record, tests: shared.tests, trades: shared.trades, stocks: shared.stocks, closes: shared.closes, limits: shared.limits };
  }

  /** Show a saved session. The coming one continues with prices from after the export. */
  async function session(asset, day) {
    const { sessions, name, exported, others } = saved[asset],
      { [name]: _, ...markets } = others[day] ?? {},
      data = structuredClone({ ...sessions[day], exported, others: markets });
    if (data.result !== null || new Date(data.start) > Date.now()) return data;
    const [coin, start] = contracts[name];
    const req = { coin, interval: "15m", startTime: +new Date(data.start), endTime: +new Date(data.closing) };
    // The chart waits for this answer, so it may not take long. The next one comes within a minute.
    const bars = await hyperliquid({ type: "candleSnapshot", req }, 2.5);
    if (!bars?.length) return data;
    data.price = [
      [data.start, 0],
      ...bars.map(bar => [iso(Math.min(bar.T + 1, Date.now())), 100 * (bar.c / start - 1)]),
    ];
    const at = Math.min(Date.now(), new Date(data.nine));
    if (at <= new Date(data.at)) return data;
    const times = data.price.map(one => +new Date(one[0])),
      moves = data.price.map(one => one[1]);
    return rebase(data, at, between(times, moves, at));
  }

  /** Ask for the newest prices every two seconds. */
  function listen(heard) {
    setInterval(async () => {
      if (!contracts || document.hidden) return;
      const mids = await hyperliquid({ type: "allMids", dex: "xyz" });
      if (!mids) return;
      const moves = Object.entries(contracts)
        .filter(([, [coin]]) => mids[coin])
        .map(([name, [coin, start]]) => [name, 100 * (mids[coin] / start - 1)]);
      heard({ time: iso(Date.now()), moves: Object.fromEntries(moves) });
    }, 2000);
  }

  return { assets, record, session, listen };
})();
