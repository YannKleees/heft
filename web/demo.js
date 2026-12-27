/* Where the page gets its data from in the demo without a server: saved forecasts, and live prices from the source. */

const source = (() => {
  const HOMES = ["https://yannkleees.github.io/heft/", ""]; // GitHub exports every hour, the copy beside the page is older
  const iso = time => `${new Date(time).toISOString().slice(0, 19)}Z`;
  let home = null,
    contracts = null;

  const read = async (address, seconds = 15) => {
    const reply = await fetch(address, { cache: "no-cache", signal: AbortSignal.timeout(1000 * seconds) });
    if (!reply.ok) throw new Error(address);
    return reply.json();
  };

  /** Ask Hyperliquid for prices of the contracts. Some networks block it, then there is no answer. */
  async function hyperliquid(question) {
    try {
      const reply = await fetch("https://api.hyperliquid.xyz/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(question),
        signal: AbortSignal.timeout(6000),
      });
      return reply.ok ? await reply.json() : null;
    } catch {
      return null;
    }
  }

  /** Read the saved record from the place with the newest forecasts. */
  async function record() {
    if (home === null) {
      const found = await Promise.all(HOMES.map(one => read(`${one}data/record.json`, one ? 4 : 15).catch(() => null)));
      const best = found.reduce(
        (best, one, i) => (one && (!found[best] || one.exported > found[best].exported) ? i : best),
        0,
      );
      if (!found[best]) throw new Error("No saved forecasts");
      home = HOMES[best];
    }
    const answer = await read(`${home}data/record.json`);
    contracts = answer.contracts;
    return answer;
  }

  /** Read a saved session. The coming one continues with prices from after the export. */
  async function session(day) {
    const data = await read(`${home}data/${day}.json`);
    if (data.result !== null || new Date(data.start) > Date.now()) return data;
    const [coin, start] = contracts["Nasdaq 100"];
    const bars = await hyperliquid({
      type: "candleSnapshot",
      req: { coin, interval: "15m", startTime: +new Date(data.start), endTime: +new Date(data.closing) },
    });
    if (!bars?.length) return data;
    data.price = [
      [data.start, 0],
      ...bars.map(bar => [iso(Math.min(bar.T + 1, Date.now())), 100 * (bar.c / start - 1)]),
    ];
    const at = Math.min(Date.now(), new Date(data.nine));
    if (at <= new Date(data.at)) return data;
    const times = data.price.map(one => +new Date(one[0])),
      moves = data.price.map(one => one[1]);
    return { ...rebase(data, at), gap: between(times, moves, at) };
  }

  /** Ask for the newest prices every two seconds. */
  function listen(heard) {
    setInterval(async () => {
      if (!contracts || document.hidden) return;
      const mids = await hyperliquid({ type: "allMids", dex: "xyz" });
      if (!mids) return;
      const moves = Object.entries(contracts).map(([name, [coin, start]]) => [name, 100 * (mids[coin] / start - 1)]);
      const { "Nasdaq 100": move, ...others } = Object.fromEntries(moves);
      heard({ time: iso(Date.now()), move, others });
    }, 2000);
  }

  return { record, session, listen };
})();
