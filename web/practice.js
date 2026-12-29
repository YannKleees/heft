/* A practice account with play money. It stays in this browser. */

const START = 10000;
let account = { cash: START, held: {}, log: [] };
try {
  account = { ...account, ...JSON.parse(memory.get("account")) };
} catch {
  // A broken entry starts a new account.
}
/** Today's session of every stock in the account, for its price and range. */
const quotes = {};
/** The order on the ticket. With all it follows the price. */
const order = { side: "buy", sum: 500, all: false };

const dollars = (value, digits = 0) =>
  settings.currency + Math.abs(value).toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const plus = value => (Math.round(value) === 0 ? dollars(0) : (value < 0 ? "\u2212" : "+") + dollars(value));
const tone = value => (Math.round(value) ? (value < 0 ? "down" : "up") : "");
const amounts = value => value.toLocaleString("en", { maximumFractionDigits: value < 100 ? 2 : 1 });

/** Today's session of a stock. Null while it loads. */
const session = asset => (data?.asset === asset && data.day === past.coming ? data : quotes[asset]);

/** Move of a stock at a moment, with the live price at the end. */
function moveAt(one, time) {
  const last = one.price.at(-1),
    known = +new Date(last?.[0] ?? one.at);
  if (time > known) return one.result ?? live?.moves[one.name] ?? one.tick?.[1] ?? last?.[1] ?? one.gap;
  return between(one.price.map(row => +new Date(row[0])), one.price.map(row => row[1]), time);
}

/** Price of a stock now and the range for tonight. Null while it loads. */
function quote(asset) {
  const one = session(asset);
  if (!one) return null;
  const move = moveAt(one, Infinity),
    time = Math.max(+new Date(one.at), Math.min(Date.now(), +new Date(one.closing))),
    view = outlook(one, time, move),
    price = part => one.close * (1 + part / 100);
  return {
    price: price(move),
    low: price(view.low),
    high: price(view.high),
    limit: (part, when) => price(view.limit(part, when)),
    open: Date.now() < new Date(one.closing),
  };
}

/** Load the stocks of the account that are not on screen, also those sold a moment ago. */
async function fetchQuotes() {
  const sold = account.log.filter(one => Date.now() - one.time < 864e5).map(one => one.asset);
  for (const asset of new Set([data.asset, ...Object.keys(account.held), ...sold])) {
    if (quotes[asset]?.day === past.coming) continue;
    try {
      const { coming } = await source.record(asset);
      quotes[asset] = await source.session(asset, coming);
    } catch {
      // The next opening of the account tries again.
    }
  }
  drawPractice();
}

const worth = asset => (account.held[asset] ? account.held[asset].shares * (quote(asset)?.price ?? account.held[asset].paid / account.held[asset].shares) : 0);

/** Most that the order can be. */
const most = () => (order.side === "buy" ? account.cash : worth(data.asset));

/** Carry out the order on the ticket at the price of now. */
function trade() {
  const asset = data.asset,
    now = quote(asset),
    value = order.sum;
  if (!now || !(value > 0) || value > most() + 0.01) return;
  const buys = order.side === "buy",
    held = (account.held[asset] ??= { shares: 0, paid: 0 }),
    part = order.all && !buys ? 1 : Math.min(1, value / (held.shares * now.price || 1)),
    shares = buys ? value / now.price : -held.shares * part;
  held.paid += buys ? value : -held.paid * part;
  held.shares += shares;
  account.cash = Math.max(0, account.cash - (buys ? value : -value));
  account.log = [{ time: Date.now(), asset, shares, value: buys ? value : -value }, ...account.log].slice(0, 50);
  if (!buys && part === 1) {
    delete account.held[asset];
    order.side = "buy";
  }
  Object.assign(order, { sum: Math.min(500, account.cash), all: false });
  if (order.side === "sell") order.sum = Math.min(500, worth(asset));
  $("done").textContent = `${buys ? "Bought" : "Sold"} ${dollars(value)} of ${names[asset]}`;
  keep();
}

/** Keep the account and show it. */
function keep() {
  memory.set("account", JSON.stringify(account));
  fill();
  drawPractice();
  paint();
}

/** Write the amount of the order into its field. */
function fill() {
  $("sum").value = order.sum.toLocaleString("en", { maximumFractionDigits: 2 });
  if (!CSS.supports("field-sizing", "content")) $("sum").style.width = `${Math.max(1, $("sum").value.length) + 0.1}ch`;
}

/** Change the order and show it. */
function set(change) {
  Object.assign(order, change);
  if (order.side === "sell" && !account.held[data.asset]) order.side = "buy";
  order.sum = order.all ? most() : Math.min(order.sum, Math.max(1, most()));
  $("done").textContent = "";
  fill();
  drawPractice();
}

/** Value of the account at a moment: the account of now without the orders that came later. */
function valueAt(time) {
  const shares = Object.fromEntries(Object.entries(account.held).map(([asset, held]) => [asset, held.shares]));
  let cash = account.cash;
  account.log
    .filter(one => one.time > time)
    .forEach(one => {
      cash += one.value;
      shares[one.asset] = (shares[one.asset] ?? 0) - one.shares;
    });
  return Object.entries(shares).reduce((sum, [asset, count]) => {
    const one = session(asset);
    return sum + (one ? count * one.close * (1 + moveAt(one, time) / 100) : 0);
  }, cash);
}

/** Draw the account since the last close and where it can be tonight, in the blocks of the main chart. */
function drawAccount(parts, cash) {
  const svg = $("curve"),
    width = svg.clientWidth,
    height = svg.clientHeight,
    one = session(data.asset);
  if (!width || !one || Object.keys(account.held).some(asset => !session(asset))) return;
  const cell = width < 600 ? 6 : 8,
    columns = Math.floor((width - 76) / cell),
    rows = Math.floor((height - 40) / cell),
    start = +new Date(one.start),
    close = +new Date(one.closing),
    now = Math.max(start + 6e4, Math.min(Date.now(), close)),
    split = now < close ? Math.round(columns * 0.6) : columns,
    time = column => (column <= split ? start + ((now - start) * column) / split : now + ((close - now) * (column - split)) / (columns - split)),
    range = (part, when) => parts.reduce((sum, { shares, now }) => sum + shares * now.limit(part, when), cash),
    levels = [0.1, 0.25, 0.4, 0.6, 0.75, 0.9],
    line = Array.from({ length: split + 1 }, (_, i) => valueAt(time(i))),
    ends = now < close ? [range(0.1, close), range(0.9, close)] : [],
    all = [...line, ...ends],
    spare = Math.max(2, 0.08 * (Math.max(...all) - Math.min(...all))),
    low = Math.min(...all) - spare,
    high = Math.max(...all) + spare,
    row = value => Math.round(((value - low) / (high - low)) * (rows - 1)),
    y = value => 8 + (1 - (value - low) / (high - low)) * (rows - 1) * cell + cell / 2 - 1,
    block = (column, index, name) =>
      `<rect x="${column * cell}" y="${8 + (rows - 1 - index) * cell}" width="${cell - 2}" height="${cell - 2}" rx="1" class="${name}"/>`;
  let blocks = "";
  for (let column = 0; column < split; column++) {
    const [from, to] = [row(line[column]), row(line[column + 1])].sort((a, b) => a - b);
    for (let index = from; index <= to; index++) blocks += block(column, index, "ink");
  }
  for (let column = split; column < columns; column++) {
    const at = levels.map(part => row(range(part, time(column + 1))));
    for (let index = at[0]; index <= at[5]; index++)
      blocks += block(column, index, index >= at[2] && index <= at[3] ? "p3" : index >= at[1] && index <= at[4] ? "p2" : "p1");
  }
  const right = columns * cell,
    axis = drawAxis(right, y, low, high, value => dollars(value), [
      ...ends.map(price => ({ price, name: "edge" })),
      { price: line.at(-1), name: line.at(-1) < START - 0.5 ? "fell" : "rose" },
    ]);
  svg.innerHTML = `${axis.lines}${blocks}<line x1="0" x2="${right}" y1="${y(line[0])}" y2="${y(line[0])}" class="zero"/>${axis.tags}
    ${words(0, height - 6, moment(start))}${now < close ? words(split * cell, height - 6, "Now") : ""}${words(right, height - 6, clock(close), 'text-anchor="end"')}`;
  svg.setAttribute("aria-label", `Value of the practice account since the last close, now ${dollars(line.at(-1))}`);
}

/** Show the account, the order and what is held. Only texts change, so that a tap or the keyboard is never interrupted. */
function drawPractice() {
  if (location.hash !== "#practice" || !data) return;
  const asset = data.asset,
    now = quote(asset),
    held = Object.keys(account.held),
    invested = held.reduce((sum, one) => sum + worth(one), 0),
    total = account.cash + invested,
    buys = order.side === "buy";
  say("total", dollars(total));
  say("gained", `${plus(total - START)} (${signed((100 * (total - START)) / START)})`);
  $("gained").className = tone(total - START);
  if (order.all) {
    order.sum = most();
    if (document.activeElement !== $("sum")) fill();
  }

  // An empty account shows what the order on the ticket would do.
  const quoted = held.map(one => ({ shares: account.held[one].shares, now: quote(one) })),
    tried = !held.length && now && order.sum <= account.cash,
    parts = tried ? [{ shares: order.sum / now.price, now }] : quoted.filter(one => one.now),
    cash = account.cash - (tried ? order.sum : 0),
    [low, high] = ["low", "high"].map(end => parts.reduce((sum, one) => sum + one.shares * one.now[end], cash));
  drawAccount(parts, cash);
  say(
    "tonight",
    !parts.some(one => one.now.open)
      ? ""
      : `${tried ? `With ${dollars(order.sum)} in ${names[asset]}, t` : "T"}onight ${dollars(low)} to ${dollars(high)}${held.length > 1 ? " if all move the same way." : " on 8 of 10 days."}`,
  );

  document.querySelectorAll("#sides button").forEach(one => {
    one.ariaPressed = one.value === order.side;
    one.disabled = one.value === "sell" && !account.held[asset];
  });
  if ($("which").length !== Object.keys(names).length)
    $("which").replaceChildren(...Object.entries(names).map(([id, name]) => new Option(name, id)));
  $("which").value = asset;
  say("which-name", names[asset]);
  say("cost", now ? settings.currency + now.price.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
  say("sum-sign", settings.currency);
  const wrong = !(order.sum > 0) || order.sum > most() + 0.01;
  $("sum").ariaInvalid = wrong;
  document.querySelectorAll("#steps button").forEach((one, i) => {
    const share = [0.25, 0.5, 0.75][i],
      step = buys ? [100, 500, 1000][i] : Math.max(1, Math.round(share * most()));
    one.textContent = i === 3 ? "All" : buys ? dollars(step) : `${100 * share}%`;
    one.disabled = i < 3 && buys && step > account.cash;
    one.ariaPressed = i === 3 ? order.all : !order.all && Math.abs(order.sum - step) < 1;
    one.onclick = () => set(i === 3 ? { all: true } : { all: false, sum: step });
  });
  const ready = now && !wrong,
    count = ready ? order.sum / now.price : 0;
  say("shares", ready ? amounts(count) : "");
  say("later-name", buys ? "Tonight, 8 of 10 days" : "You keep");
  say("later", !ready ? "" : buys ? (now.open ? `${dollars(count * now.low)} to ${dollars(count * now.high)}` : "Closed") : dollars(most() - order.sum));
  say("trade", order.sum > most() + 0.01 ? `Only ${dollars(most())} ${buys ? "free" : "held"}` : `${buys ? "Buy" : "Sell"} ${names[asset]}`);
  $("trade").disabled = !ready;

  say("invested", dollars(invested));
  say("free", dollars(account.cash));
  $("meter").firstChild.style.width = `${(100 * invested) / total}%`;
  drawHeld(held);
  drawOrders();
  $("reset").hidden = !account.log.length && !held.length;
  say("currency", settings.currency === "$" ? "Use \u20ac" : "Use $");
}

/** List what is held. A tap puts it on the ticket to sell. */
function drawHeld(held) {
  const list = $("held");
  if ([...list.children].map(line => line.dataset.asset).join() !== held.join())
    list.replaceChildren(
      ...held.map(asset => {
        const line = make("li"),
          row = make("button");
        line.dataset.asset = asset;
        row.append(make("b", names[asset]), make("span"), make("b"), make("small"), make("small"));
        row.onclick = async () => {
          if (asset !== data.asset) await change(asset);
          set({ side: "sell", all: true });
          $("ticket").scrollIntoView({ block: "nearest", behavior: "smooth" });
        };
        line.append(row);
        return line;
      }),
    );
  held.forEach((asset, i) => {
    const [, line, value, count, gain] = list.children[i].firstChild.children,
      { shares, paid } = account.held[asset],
      won = worth(asset) - paid,
      one = session(asset);
    line.innerHTML = one?.price.length ? spark(one.price.map(row => row[1])) : "";
    line.className = one && moveAt(one, Infinity) < 0 ? "down" : "up";
    value.textContent = dollars(worth(asset));
    count.textContent = `${amounts(shares)} shares`;
    gain.textContent = `${plus(won)} (${signed((100 * won) / paid, 1)})`;
    gain.className = tone(won);
  });
}

/** List the latest orders. */
function drawOrders() {
  const list = $("orders"),
    key = `${account.log[0]?.time} ${settings.currency}`;
  $("h-orders").hidden = !account.log.length;
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  list.replaceChildren(
    ...account.log.slice(0, 6).map(one => {
      const line = make("li");
      line.append(
        make("span", `${one.value > 0 ? "Bought" : "Sold"} ${names[one.asset]}`),
        make("span", `${short(new Date(one.time).toISOString().slice(0, 10))}, ${clock(one.time)}`),
        make("b", dollars(one.value)),
      );
      return line;
    }),
  );
}

document.querySelectorAll("#sides button").forEach(one => {
  one.onclick = () => set({ side: one.value, all: one.value === "sell", sum: 500 });
});
$("which").onchange = async () => {
  await change($("which").value);
  set({ side: "buy", all: false });
};
$("sum").oninput = () => {
  Object.assign(order, { all: false, sum: readAmount($("sum").value) ?? 0 });
  if (!CSS.supports("field-sizing", "content")) $("sum").style.width = `${Math.max(1, $("sum").value.length) + 0.1}ch`;
  $("done").textContent = "";
  drawPractice();
};
$("sum").onkeydown = event => {
  if (event.key === "Enter") $("sum").blur();
};
$("trade").onclick = trade;
$("currency").onclick = () => {
  settings.currency = settings.currency === "$" ? "\u20ac" : "$";
  memory.set("currency", settings.currency);
  $("sign").textContent = settings.currency;
  paint();
  drawPractice();
};
$("reset").onclick = () => {
  if ($("reset").textContent === "Reset") {
    $("reset").textContent = "Sell all and start again?";
    return setTimeout(() => ($("reset").textContent = "Reset"), 4000);
  }
  $("reset").textContent = "Reset";
  account = { cash: START, held: {}, log: [] };
  Object.assign(order, { side: "buy", sum: 500, all: false });
  $("done").textContent = "";
  keep();
};
new ResizeObserver(drawPractice).observe($("curve"));
fill();

/** Say on the main page what is still in the stock. */
function drawOwn() {
  const held = data.day === past.coming ? account.held[data.asset] : null,
    now = held && quote(data.asset),
    value = now && held.shares * now.price;
  $("own").hidden = !value || playing;
  if (value) say("own", `You hold ${dollars(value)}${Math.round(value - held.paid) ? `, ${plus(value - held.paid)}` : ""}`);
}
