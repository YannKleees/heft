/* What someone really owns, and what all of it together can be worth tonight. It stays in this browser. */

const EXAMPLE = { NVDA: 20, AAPL: 10, TSLA: 5 };
let shares = {};
try {
  shares = JSON.parse(memory.get("portfolio")) ?? {};
} catch {
  // A broken entry starts an empty portfolio.
}
/** Today's session of every stock that is owned, for its price and range. */
const quotes = {};

const dollars = value => `$${Math.abs(value).toLocaleString("en", { maximumFractionDigits: 0 })}`;
const plus = value => (Math.round(value) === 0 ? dollars(0) : (value < 0 ? "\u2212" : "+") + dollars(value));
const tone = value => (Math.round(value) ? (value < 0 ? "down" : "up") : "");
const counted = count => `${count.toLocaleString("en", { maximumFractionDigits: 3 })} ${count === 1 ? "share" : "shares"}`;

/** Today's session of a stock. Undefined while it loads. */
const session = asset => (data?.asset === asset && data.day === past.coming ? data : quotes[asset]);

/** Move of a stock at a moment, with the live price at the end. */
function moveAt(one, time) {
  const last = one.price.at(-1),
    known = +new Date(last?.[0] ?? one.at);
  if (time > known) return one.result ?? live?.moves[one.name] ?? one.tick?.[1] ?? last?.[1] ?? one.gap;
  return between(one.price.map(row => +new Date(row[0])), one.price.map(row => row[1]), time);
}

/** Price of a stock now and its range until the close. Null while it loads. */
function quote(asset) {
  const one = session(asset);
  if (!one) return null;
  const move = moveAt(one, Infinity),
    time = Math.max(+new Date(one.at), Math.min(Date.now(), +new Date(one.closing))),
    view = outlook(one, time, move),
    price = part => one.close * (1 + part / 100);
  return { price: price(move), close: one.close, limit: (part, when) => price(view.limit(part, when)) };
}

/** Load the stocks that are not on screen. */
async function fetchQuotes() {
  for (const asset of new Set([data.asset, ...Object.keys(shares)])) {
    if (quotes[asset]?.day === past.coming) continue;
    try {
      const { coming } = await source.record(asset);
      quotes[asset] = await source.session(asset, coming);
    } catch {
      // The next opening of the page tries again.
    }
  }
  drawPortfolio();
}

/**
 * Add the ranges of all stocks up. They do not all move the same way, so the sum is narrower than its parts.
 * How much was learned from 28 companies until 2023, see together in stocks.py.
 */
function combine(owned, part, when) {
  const r = past.stocks.portfolio.correlation,
    middle = owned.reduce((sum, one) => sum + one.count * one.limit(0.5, when), 0),
    ways = owned.map(one => Math.abs(one.count * (one.limit(part, when) - one.limit(0.5, when)))),
    whole = ways.reduce((sum, way) => sum + way, 0),
    width = Math.sqrt(r * whole ** 2 + (1 - r) * ways.reduce((sum, way) => sum + way ** 2, 0));
  return { value: middle + Math.sign(part - 0.5) * width, width, whole, parts: ways.map(way => (way * (r * whole + (1 - r) * way)) / width ** 2) };
}

/** Draw the portfolio since the last close and where it can be tonight, in the blocks of the main chart. */
function drawCurve(owned) {
  const svg = $("curve"),
    width = svg.clientWidth,
    height = svg.clientHeight;
  if (!width || !owned.length) return svg.replaceChildren();
  const one = session(owned[0].asset),
    cell = width < 480 ? 6 : 8,
    columns = Math.floor((width - 72) / cell),
    rows = Math.floor((height - 28) / cell),
    start = +new Date(one.start),
    close = +new Date(one.closing),
    now = Math.max(start + 6e4, Math.min(Date.now(), close)),
    open = now < close,
    split = open ? Math.round(columns * 0.6) : columns,
    time = column => (column <= split ? start + ((now - start) * column) / split : now + ((close - now) * (column - split)) / (columns - split)),
    line = Array.from({ length: split + 1 }, (_, i) =>
      owned.reduce((sum, { asset, count, close }) => sum + count * close * (1 + moveAt(session(asset), i === split ? Infinity : time(i)) / 100), 0),
    ),
    ends = open ? [0.1, 0.9].map(part => combine(owned, part, close).value) : [],
    low = Math.min(...line, ...ends),
    high = Math.max(low + 1, ...line, ...ends),
    row = value => Math.round(((value - low) / (high - low)) * (rows - 1)),
    block = (column, index, name) =>
      `<rect x="${column * cell}" y="${(rows - 1 - index) * cell}" width="${cell - 2}" height="${cell - 2}" rx="1" class="${name}"/>`;
  let blocks = "";
  for (let column = 0; column < split; column++) {
    const [from, to] = [row(line[column]), row(line[column + 1])].sort((a, b) => a - b);
    for (let index = from; index <= to; index++) blocks += block(column, index, "ink");
  }
  for (let column = split; column < columns; column++) {
    const at = [0.1, 0.25, 0.4, 0.6, 0.75, 0.9].map(part => row(combine(owned, part, time(column + 1)).value));
    for (let index = at[0]; index <= at[5]; index++)
      blocks += block(column, index, index >= at[2] && index <= at[3] ? "p3" : index >= at[1] && index <= at[4] ? "p2" : "p1");
  }
  const right = columns * cell,
    labels = ends.map((value, i) => words(right + 8, (rows - 1 - row(value)) * cell + (i ? 11 : 4), dollars(value), 'class="strong"'));
  svg.innerHTML = `${blocks}${labels.join("")}${words(0, height - 4, moment(start))}${open ? words(right, height - 4, `Tonight ${clock(close)}`, 'text-anchor="end"') : ""}`;
  svg.setAttribute("aria-label", `The portfolio since the last close, now ${dollars(line.at(-1))}.${open ? ` Tonight ${dollars(ends[0])} to ${dollars(ends[1])} on 8 of 10 days.` : ""}`);
}

/** Show what everything is worth, where it can be tonight and which stock carries the risk. */
function drawPortfolio() {
  if (location.hash !== "#portfolio" || !data) return;
  const all = Object.keys(shares),
    owned = all.map(asset => ({ asset, count: shares[asset], ...quote(asset) })).filter(one => one.price),
    ready = owned.length === all.length,
    total = owned.reduce((sum, one) => sum + one.count * one.price, 0),
    before = owned.reduce((sum, one) => sum + one.count * one.close, 0),
    closing = all.length && ready ? +new Date(session(all[0]).closing) : 0,
    risk = closing > Date.now() ? combine(owned, 0.1, closing) : null;
  $("portfolio").className = all.length ? "" : "empty";
  if (all.length && !ready) return;
  say("total", all.length ? dollars(total) : "What do you own?");
  say("gained", all.length ? `${plus(total - before)} (${signed((100 * (total - before)) / before)})` : "Add your stocks and see what they can be worth tonight, all together.");
  $("gained").className = all.length ? tone(total - before) : "";
  drawCurve(owned);
  const saved = risk ? Math.round(100 * (1 - risk.width / risk.whole)) : 0;
  say("spread", saved > 1 ? `Owning ${all.length} stocks makes the range ${saved}% narrower than their single ranges added up.` : "");
  drawOwned(owned, risk);
  if ($("ticket").open) drawTicket();
}

/** List the stocks. Only texts change, so that a tap is never interrupted. */
function drawOwned(owned, risk) {
  const list = $("owned");
  if ([...list.children].map(line => line.dataset.asset).join() !== owned.map(one => one.asset).join())
    list.replaceChildren(
      ...owned.map(({ asset }) => {
        const line = make("li"),
          row = make("button");
        line.dataset.asset = asset;
        row.append(make("b", names[asset]), make("b"), make("small"), make("small"));
        row.onclick = () => openTicket(asset);
        line.append(row);
        return line;
      }),
    );
  owned.forEach(({ count, price, close }, i) => {
    const [, value, note, move] = list.children[i].firstChild.children;
    value.textContent = dollars(count * price);
    note.textContent = `${counted(count)}${risk && owned.length > 1 ? `, ${Math.round(100 * risk.parts[i])}% of the risk` : ""}`;
    move.textContent = signed(100 * (price / close - 1));
    move.className = price < close ? "down" : "up";
  });
}

/** Open the sheet for a stock that is owned, or for a new one. */
async function openTicket(asset) {
  const next = asset ?? [data.asset, ...Object.keys(names)].find(one => one !== "NDX" && !shares[one]);
  $("which").replaceChildren(...Object.keys(names).filter(one => one !== "NDX").map(one => new Option(names[one], one)));
  $("which").value = next;
  $("which").disabled = Boolean(asset);
  $("count").value = shares[next] ?? "";
  $("remove").hidden = !asset;
  $("ticket").showModal();
  drawTicket();
  await need(next);
}

/** Load the price of the stock on the sheet. */
async function need(asset) {
  try {
    if (!session(asset)) quotes[asset] = await source.session(asset, (await source.record(asset)).coming);
  } catch {
    return;
  }
  drawTicket();
}

/** Read a number of shares like 5, 2.5 or 2,5. Anything else gives 0. */
function readCount() {
  const count = Number($("count").value.trim().replace(",", "."));
  return count > 0 && count < 1e6 ? count : 0;
}

/** Show what the shares on the sheet are worth now and tonight. */
function drawTicket() {
  const asset = $("which").value,
    count = readCount(),
    now = quote(asset);
  say("which-name", names[asset]);
  if (!CSS.supports("field-sizing", "content")) $("count").style.width = `${Math.max(1, $("count").value.length) + 0.1}ch`;
  say("later", count && now ? `Worth ${dollars(count * now.price)} now` : now ? `$${now.price.toFixed(2)} each` : "");
  $("save").disabled = !count;
}

/** Keep the portfolio and show it. */
function keep(next) {
  shares = next;
  memory.set("portfolio", JSON.stringify(shares));
  $("ticket").close();
  fetchQuotes();
  paint();
}

$("add").onclick = () => openTicket();
$("example").onclick = () => keep({ ...EXAMPLE });
$("save").onclick = () => readCount() && keep({ ...shares, [$("which").value]: readCount() });
$("remove").onclick = () => {
  const { [$("which").value]: _, ...rest } = shares;
  keep(rest);
};
$("which").onchange = () => {
  $("count").value = shares[$("which").value] ?? $("count").value;
  drawTicket();
  need($("which").value);
};
$("count").oninput = drawTicket;
$("count").onkeydown = event => {
  if (event.key === "Enter") $("save").click();
};
/** A tap beside the sheet closes it. */
$("ticket").onclick = event => {
  if (event.target === $("ticket")) $("ticket").close();
};
new ResizeObserver(drawPortfolio).observe($("curve"));

/** Say on the main page how much of the stock is owned. */
function drawOwn() {
  const count = data.day === past.coming ? shares[data.asset] : 0,
    now = count && quote(data.asset);
  $("own").hidden = !now || playing;
  if (now) say("own", `You own ${counted(count)}, ${dollars(count * now.price)}`);
}
