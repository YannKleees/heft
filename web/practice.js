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
const order = { buys: true, sum: 500, all: false };

const dollars = (value, digits = 0) =>
  settings.currency + Math.abs(value).toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const plus = value => (Math.round(value) === 0 ? dollars(0) : (value < 0 ? "\u2212" : "+") + dollars(value));
const tone = value => (Math.round(value) ? (value < 0 ? "down" : "up") : "");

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
const most = () => (order.buys ? account.cash : worth(data.asset));

/** Carry out the order on the ticket at the price of now. */
function trade() {
  const asset = data.asset,
    now = quote(asset),
    { buys, all } = order,
    value = order.sum;
  if (!now || !(value > 0) || value > most() + 0.01) return;
  const held = (account.held[asset] ??= { shares: 0, paid: 0 }),
    part = all ? 1 : Math.min(1, value / (held.shares * now.price || 1)),
    shares = buys ? value / now.price : -held.shares * part;
  held.paid += buys ? value : -held.paid * part;
  held.shares += shares;
  account.cash = Math.max(0, account.cash - (buys ? value : -value));
  account.log = [{ time: Date.now(), asset, shares, value: buys ? value : -value }, ...account.log].slice(0, 50);
  if (!buys && part === 1) delete account.held[asset];
  $("ticket").close();
  $("done").textContent = `${buys ? "Bought" : "Sold"} ${dollars(value)} of ${names[asset]}`;
  keep();
  $("held").querySelector(`[data-asset="${buys ? asset : "cash"}"]`)?.animate([{ background: "var(--p1)" }, {}], 900);
}

/** Keep the account and show it. */
function keep() {
  memory.set("account", JSON.stringify(account));
  drawPractice();
  paint();
}

/** Open the ticket to buy, or to sell what is held. */
async function openTicket(buys, asset = data.asset) {
  if (asset !== data.asset) await change(asset);
  Object.assign(order, { buys, all: !buys, sum: buys ? Math.min(500, account.cash) : worth(asset) });
  fill();
  $("ticket").showModal();
  $("trade").focus();
  drawTicket();
}

/** Write the amount of the order into its field. */
function fill() {
  $("sum").value = order.sum.toLocaleString("en", { maximumFractionDigits: 0 });
  fitSum();
}

/** Give the field the width of its text. */
function fitSum() {
  if (!CSS.supports("field-sizing", "content")) $("sum").style.width = `${Math.max(1, $("sum").value.length) + 0.1}ch`;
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
function drawAccount(held) {
  const svg = $("curve"),
    one = session(data.asset);
  svg.classList.toggle("empty", !held.length);
  if (!held.length || !one || held.some(asset => !session(asset))) return svg.replaceChildren();
  const width = svg.clientWidth,
    height = svg.clientHeight;
  if (!width) return;
  const cell = width < 480 ? 6 : 8,
    columns = Math.floor((width - 72) / cell),
    rows = Math.floor((height - 28) / cell),
    parts = held.map(asset => ({ shares: account.held[asset].shares, now: quote(asset) })),
    start = +new Date(one.start),
    close = +new Date(one.closing),
    now = Math.max(start + 6e4, Math.min(Date.now(), close)),
    open = now < close,
    split = open ? Math.round(columns * 0.6) : columns,
    time = column => (column <= split ? start + ((now - start) * column) / split : now + ((close - now) * (column - split)) / (columns - split)),
    range = (part, when) => parts.reduce((sum, { shares, now }) => sum + shares * now.limit(part, when), account.cash),
    levels = [0.1, 0.25, 0.4, 0.6, 0.75, 0.9],
    line = Array.from({ length: split + 1 }, (_, i) => valueAt(time(i))),
    ends = open ? [range(0.1, close), range(0.9, close)] : [line.at(-1)],
    all = [...line, ...ends],
    low = Math.min(...all),
    high = Math.max(low + 1, ...all),
    row = value => Math.round(((value - low) / (high - low)) * (rows - 1)),
    block = (column, index, name) =>
      `<rect x="${column * cell}" y="${(rows - 1 - index) * cell}" width="${cell - 2}" height="${cell - 2}" rx="1" class="${name}"/>`;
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
    labels = open ? ends.map(value => words(right + 8, (rows - 1 - row(value)) * cell + (value === ends[1] ? 11 : 4), dollars(value))) : [];
  svg.innerHTML = `${blocks}${labels.join("")}${words(0, height - 4, moment(start))}${open ? words(right, height - 4, `Tonight ${clock(close)}`, 'text-anchor="end"') : ""}`;
  svg.setAttribute("aria-label", `The account since the last close, now ${dollars(line.at(-1))}.${open ? ` Tonight ${dollars(ends[0])} to ${dollars(ends[1])} on 8 of 10 days${held.length > 1 ? ", if all stocks move the same way" : ""}.` : ""}`);
}

/** Show the money and what is held. */
function drawPractice() {
  if (location.hash !== "#practice" || !data) return;
  const held = Object.keys(account.held),
    total = held.reduce((sum, one) => sum + worth(one), account.cash),
    gain = total - START;
  say("total", dollars(total));
  say("gained", held.length || Math.round(gain) ? `${plus(gain)} (${signed((100 * gain) / START)})` : "Buy a stock and see what happens.");
  $("gained").className = tone(gain);
  drawAccount(held);
  drawHeld(held);
  $("buy").disabled = account.cash < 1;
  $("reset").hidden = !account.log.length && !held.length;
  if ($("ticket").open) drawTicket();
}

/** Show the order. */
function drawTicket() {
  const now = quote(data.asset),
    { buys } = order,
    limit = most();
  if (order.all) {
    order.sum = limit;
    if (document.activeElement !== $("sum")) fill();
  }
  if ($("which").length !== Object.keys(names).length)
    $("which").replaceChildren(...Object.entries(names).map(([id, name]) => new Option(name, id)));
  $("which").value = data.asset;
  $("which").disabled = !buys;
  say("which-name", names[data.asset]);
  say("sum-sign", settings.currency);
  const over = order.sum > limit + 0.01,
    ready = now && order.sum > 0 && !over,
    part = limit ? Math.min(100, (100 * order.sum) / limit) : 0;
  $("sum").ariaInvalid = over;
  if (document.activeElement !== $("share")) $("share").value = part;
  $("share").style.setProperty("--part", `${part && Math.max(1, Math.round(part / 2.5)) * 2.5}%`);
  $("share").ariaValueText = dollars(order.sum);
  const count = ready ? order.sum / now.price : 0;
  say(
    "later",
    over
      ? `You have ${dollars(limit)}.`
      : !ready
        ? ""
        : !buys
          ? order.all ? "Everything" : `You keep ${dollars(limit - order.sum)}.`
          : now.open
            ? `Tonight ${dollars(count * now.low)} to ${dollars(count * now.high)}`
            : "",
  );
  say("trade", buys ? "Buy" : "Sell");
  $("trade").disabled = !ready;
}

/** List what is held and the cash. A tap on a stock sells it. Only texts change, so that a tap is never interrupted. */
function drawHeld(held) {
  const list = $("held"),
    keys = held.length ? [...held, "cash"] : [];
  if ([...list.children].map(line => line.dataset.asset).join() !== keys.join())
    list.replaceChildren(
      ...keys.map(asset => {
        const line = make("li"),
          row = make(asset === "cash" ? "div" : "button");
        line.dataset.asset = asset;
        row.append(make("span", names[asset] ?? "Cash"), make("small"), make("b"));
        if (asset !== "cash") row.onclick = () => openTicket(false, asset);
        line.append(row);
        return line;
      }),
    );
  keys.forEach((asset, i) => {
    const [, gain, value] = list.children[i].firstChild.children;
    value.textContent = dollars(asset === "cash" ? account.cash : worth(asset));
    if (asset === "cash") return;
    const won = worth(asset) - account.held[asset].paid;
    gain.textContent = Math.round(won) ? plus(won) : "";
    gain.className = tone(won);
  });
}

$("buy").onclick = () => openTicket(true);
$("trade").onclick = trade;
$("which").onchange = async () => {
  await change($("which").value);
  drawTicket();
};
$("sum").oninput = () => {
  Object.assign(order, { all: false, sum: readAmount($("sum").value) ?? 0 });
  fitSum();
  drawTicket();
};
$("sum").onkeydown = event => {
  if (event.key === "Enter") $("sum").blur();
};
/** Drag to a round amount, the end is everything. */
$("share").oninput = () => {
  const part = +$("share").value / 100,
    limit = most(),
    step = limit > 2000 ? 100 : limit > 200 ? 10 : 1;
  Object.assign(order, { all: part === 1, sum: part === 1 ? limit : Math.min(limit, Math.round((part * limit) / step) * step) });
  fill();
  drawTicket();
};
/** A tap beside the ticket closes it. */
$("ticket").onclick = event => {
  if (event.target === $("ticket")) $("ticket").close();
};
$("reset").onclick = () => {
  if ($("reset").textContent === "Start again") {
    $("reset").textContent = "Tap again to clear everything";
    return setTimeout(() => ($("reset").textContent = "Start again"), 4000);
  }
  $("reset").textContent = "Start again";
  account = { cash: START, held: {}, log: [] };
  keep();
};
new ResizeObserver(drawPractice).observe($("curve"));

/** Say on the main page what is still in the stock. */
function drawOwn() {
  const held = data.day === past.coming ? account.held[data.asset] : null,
    now = held && quote(data.asset),
    value = now && held.shares * now.price;
  $("own").hidden = !value || playing;
  if (value) say("own", `You hold ${dollars(value)}${Math.round(value - held.paid) ? `, ${plus(value - held.paid)}` : ""}`);
}
