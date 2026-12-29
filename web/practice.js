/* A practice account with play money. It stays in this browser. */

const START = 10000;
let account = { cash: START, held: {} };
try {
  account = JSON.parse(memory.get("account")) ?? account;
} catch {
  // A broken entry starts a new account.
}
/** Today's session of every stock in the account, for its price and range. */
const quotes = {};
let stake = 500;

/** Choose how much to buy. */
function pick(value) {
  stake = value;
  drawPractice();
}

const dollars = value => settings.currency + Math.abs(value).toLocaleString("en", { maximumFractionDigits: 0 });
const plus = value => (Math.round(value) === 0 ? dollars(0) : (value < 0 ? "\u2212" : "+") + dollars(value));

/** Price of a stock now and the range for tonight. Null while it loads. */
function quote(asset) {
  const one = data?.asset === asset && data.day === past.coming ? data : quotes[asset];
  if (!one) return null;
  const last = one.price.at(-1),
    move = one.result ?? live?.moves[one.name] ?? one.tick?.[1] ?? last?.[1] ?? one.gap,
    time = Math.max(+new Date(one.at), Math.min(Date.now(), +new Date(one.closing)));
  const { low, high } = outlook(one, time, move),
    price = part => one.close * (1 + part / 100);
  return { name: one.name, price: price(move), low: price(low), high: price(high), open: Date.now() < new Date(one.closing) };
}

/** Load the stocks in the account that are not on screen. */
async function fetchQuotes() {
  for (const asset of new Set([...Object.keys(account.held), data.asset])) {
    if (quotes[asset]) continue;
    try {
      const { coming } = await source.record(asset);
      quotes[asset] = await source.session(asset, coming);
    } catch {
      // The next opening of the account tries again.
    }
  }
  drawPractice();
}

/** Keep the account and show it. */
function book(change) {
  change();
  memory.set("account", JSON.stringify(account));
  drawPractice();
  paint();
}

/** Put play money into a stock at the price of now. */
function buy(asset, value) {
  const now = quote(asset);
  if (!now || value > account.cash) return;
  book(() => {
    const held = (account.held[asset] ??= { shares: 0, paid: 0 });
    held.shares += value / now.price;
    held.paid += value;
    account.cash -= value;
  });
}

/** Take all money out of a stock again. */
function sell(asset) {
  const now = quote(asset);
  if (!now) return;
  book(() => {
    account.cash += account.held[asset].shares * now.price;
    delete account.held[asset];
  });
}

/** Show the total, what is still in each stock and what can be bought. */
function drawPractice() {
  if (location.hash !== "#practice" || !data) return;
  const rows = Object.entries(account.held).map(([asset, held]) => ({ asset, held, now: quote(asset) })),
    worth = row => (row.now ? row.held.shares * row.now.price : row.held.paid),
    invested = rows.reduce((sum, row) => sum + worth(row), 0),
    total = account.cash + invested;
  const box = $("account"),
    line = (tag, text, name) => box.appendChild(make(tag, text, name));
  box.replaceChildren();
  const paid = rows.reduce((sum, row) => sum + row.held.paid, 0),
    gained = total - START,
    facts = line("dl", "");
  line("p", "Play money");
  for (const [name, value, look] of [
    ["Total", dollars(total), ""],
    ["Gain", `${plus(gained)} (${signed((100 * gained) / START)})`, Math.round(gained) ? (gained < 0 ? "down" : "up") : ""],
    ["Invested", dollars(paid), ""],
    ["Now worth", dollars(invested), ""],
    ["Free", dollars(account.cash), ""],
  ]) {
    const fact = make("div");
    fact.append(make("dt", name), make("dd", value, look));
    facts.append(fact);
  }

  const list = line("ul", "", "held");
  rows.forEach(row => {
    const item = make("li"),
      gain = worth(row) - row.held.paid,
      out = Object.assign(make("button", "Sell"), { onclick: () => sell(row.asset), ariaLabel: `Sell ${names[row.asset]}` });
    item.append(make("b", names[row.asset]), make("b", dollars(worth(row))));
    item.append(
      make("span", `Paid ${dollars(row.held.paid)}`),
      make("span", plus(gain), Math.round(gain) ? (gain < 0 ? "down" : "up") : ""),
    );
    if (row.now?.open)
      item.append(
        make("span", `Tonight ${dollars(row.held.shares * row.now.low)} to ${dollars(row.held.shares * row.now.high)}`),
      );
    else item.append(make("span"));
    item.append(out);
    list.append(item);
  });

  const now = quote(data.asset),
    name = names[data.asset];
  line("h3", now ? `${name} at ${settings.currency}${now.price.toFixed(2)}` : `Loading ${name}`);
  if (now) {
    const sums = line("div", "", "sums");
    [100, 500, 1000, 5000].forEach(value => {
      sums.append(Object.assign(make("button", dollars(value)), { onclick: () => pick(value), ariaPressed: value === stake }));
    });
    line("button", `Buy ${dollars(stake)}`, "buy").onclick = () => buy(data.asset, stake);
    box.lastChild.disabled = stake > account.cash;
  }
  box.append(
    Object.assign(make("button", settings.currency === "$" ? "Show \u20ac" : "Show $", "again"), {
      onclick: () => {
        settings.currency = settings.currency === "$" ? "\u20ac" : "$";
        memory.set("currency", settings.currency);
        $("sign").textContent = settings.currency;
        paint();
        drawPractice();
      },
    }),
  );
  if (rows.length || Math.round(total) !== START)
    box.append(
      Object.assign(make("button", "Reset", "again"), {
        onclick: () => book(() => (account = { cash: START, held: {} })),
      }),
    );
}

/** Say on the main page what is still in the stock. */
function drawOwn() {
  const held = data.day === past.coming ? account.held[data.asset] : null,
    now = held && quote(data.asset),
    value = now && held.shares * now.price;
  $("own").hidden = !value || playing;
  if (value) say("own", `You hold ${dollars(value)}, ${plus(value - held.paid)}`);
}
