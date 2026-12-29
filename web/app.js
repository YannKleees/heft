const $ = id => document.getElementById(id);
const TITLE = document.title;
let names = {},
  past = null,
  data = null,
  grid = null,
  picked = null,
  asked = 0,
  listed = null,
  ranked = null,
  wanted = null,
  live = null,
  heard = Date.now(),
  travel = null,
  playing = 0,
  view = null,
  opened = null,
  busy = "",
  amount = 500,
  tall = 0;

/** What the browser remembers between visits. Some browsers do not allow it. */
const memory = {
  get(name) {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  set(name, value) {
    try {
      localStorage.setItem(name, value);
    } catch {
      // Then the next visit starts from the beginning.
    }
  },
};

const settings = {
  chart: memory.get("chart") ?? "blocks",
};

const make = (tag, text = "", name = "") =>
  Object.assign(document.createElement(tag), { textContent: text, className: name });
const signed = (move, digits = 2) =>
  `${+move.toFixed(digits) === 0 ? "" : move < 0 ? "\u2212" : "+"}${Math.abs(move).toFixed(digits)}%`;
const date = day =>
  new Date(`${day}T12:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
const short = day =>
  new Date(`${day}T12:00Z`)
    .toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })
    .replace(",", "");
/** Name a day in the header, the one of now in one word. */
const isToday = day => day === new Date().toLocaleDateString("en-CA");
const label = day => (isToday(day) ? "Today" : short(day));
const clock = time => new Date(time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const moment = time => `${new Date(time).toLocaleDateString("en-GB", { weekday: "short" })} ${clock(time)}`;

/** Say how long it takes until a moment. */
function until(time) {
  const minutes = Math.round((new Date(time) - Date.now()) / 60000),
    hours = Math.floor(minutes / 60);
  return hours >= 24
    ? `${Math.floor(hours / 24)} d ${hours % 24} h`
    : hours
      ? `${hours} h ${minutes % 60} min`
      : `${minutes} min`;
}

/** Change a text only when it is new, so that a selection survives. */
const say = (id, text) => {
  if ($(id).textContent !== text) $(id).textContent = text;
};
/** Name the asset at the start of a sentence. */
const called = () => `${data.asset === "NDX" ? "The " : ""}${data.name}`;

const inside = row => row.edges[0] <= row.change && row.change <= row.edges[4];
/** Look at the session from the moment under the pointer, from now while it runs, or from 9:00. */
function paint(fresh = false) {
  drawSpans();
  drawStory();
  if (span && joined?.asset === data.asset) return drawSpan();
  const [time, move] = travel ?? data.tick ?? [data.at, data.gap];
  view = outlook(data, +new Date(time), move);
  const seen = playing
    ? {
        ...data,
        result: null,
        price: data.price.filter(one => +new Date(one[0]) <= time),
        tick: [time, move],
        frame: [...data.price.map(one => one[1]), data.result],
      }
    : data;
  grid = drawChart($("chart"), seen, view, picked, fresh);
  if (fresh) tall = 0;
  drawAnswer(seen);
}

/** Read an amount like 500, 1,000 or 1.000,50. Anything else gives null. */
function readAmount(text) {
  const plain = text.replace(/[\s'\u2019\u20ac$]/g, "").replace(/[.,](?=\d{3}(\D|$))/g, "");
  const value = /^\d+([.,]\d{0,2})?$/.test(plain) ? Number(plain.replace(",", ".")) : 0;
  return value >= 1 && value <= 1e7 ? value : null;
}

/** Write money, small amounts with cents. */
function money(value, digits = amount < 100 ? 2 : 0) {
  return (
    "$" + Math.abs(value).toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits })
  );
}

/** Say what a move in percent means for the amount. */
function gain(move) {
  const value = (amount * move) / 100,
    text = money(value);
  return /[1-9]/.test(text) ? (value < 0 ? "\u2212" : "+") + text : text;
}

/** Write the price, the change in money and in percent, and what kind of day it is. */
function drawNow(text, move, change, mood) {
  say("price", text);
  say("change", `${change < 0 ? "\u2212" : "+"}${Math.abs(change).toFixed(2)} (${signed(move)})`);
  $("change").className = move < 0 ? "down" : "up";
  say("mood", mood);
  $("mood").disabled = Boolean(playing);
}

/** Say whether the move is normal and what the range means in money. A tap on the word explains it. */
function drawAnswer(seen) {
  const done = seen.result !== null,
    over = !done && !playing && new Date(seen.closing) < Date.now(),
    [time, move] = done ? [seen.closing, seen.result] : (seen.tick ?? seen.price.at(-1) ?? [seen.at, seen.gap]),
    night = new Date(time) < new Date(seen.nine),
    unit = night ? "nights" : "days",
    sizes = night ? seen.nights : seen.days,
    share = sizes.filter(one => one >= Math.abs(move)).length / sizes.length,
    still = Math.abs(move) < 0.05 || !sizes.length,
    verdict = share >= 0.3 ? "normal" : share >= 0.1 ? "larger than usual" : "unusual",
    way = Math.abs(move) < 0.05 ? "unchanged" : `${move < 0 ? "down" : "up"} ${Math.abs(move).toFixed(1)}%`;
  drawNow(price(seen, move), move, (seen.close * move) / 100, playing ? moment(time) : !sizes.length ? "" : `${verdict[0].toUpperCase()}${verdict.slice(1)}`);
  say("verdict", `${called()} ${done ? "closed" : over ? "was" : "is"} ${way}.${still ? "" : ` That is ${verdict}.`}`);
  const often = Math.min(9, Math.round(10 * share));
  const why = still
    ? "Compared with the last close."
    : share >= 0.1
      ? `On ${often} of 10 ${unit}, the price moves at least this much.`
      : share
        ? `Since the last close. Only 1 of ${Math.round(1 / share)} ${unit} moves this much.`
        : `Since the last close. None of the last ${sizes.length} ${unit} moved this much.`;
  say("why", why);
  const range = over && !travel ? grid.first : view,
    [low, high] = [range.low, range.high].map(edge => money(amount * (1 + edge / 100)));
  say(
    "worth",
    done
      ? ` became ${money(amount * (1 + move / 100))}, forecast ${low} to ${high}.`
      : over
        ? ` had a forecast of ${low} to ${high}.`
        : ` becomes ${low} to ${high} on 8 of 10 days.`,
  );
  // The line only grows, otherwise the chart would jump when a number gets shorter.
  $("stake").style.minHeight = `${tall}px`;
  tall = Math.max(tall, $("stake").offsetHeight);
  $("stake").style.minHeight = `${tall}px`;
  drawOwn();
}

/** Show the top story of the day. */
function drawStory() {
  $("story").hidden = !data.top;
  if (!data.top) return;
  say("story", data.top.title);
  $("story").href = data.top.url;
}

/** Give the field for the amount the width of its text. */
function fit() {
  if (!CSS.supports("field-sizing", "content")) $("amount").style.width = `${Math.max(1, $("amount").value.length) + 0.05}ch`;
}

$("amount").oninput = () => {
  const value = readAmount($("amount").value);
  $("amount").ariaInvalid = value === null;
  fit();
  if (value === null) return;
  amount = value;
  memory.set("amount", amount);
  if (data) paint();
};
$("amount").onblur = () => {
  $("amount").value = amount.toLocaleString("en");
  $("amount").ariaInvalid = false;
  fit();
};
$("amount").onkeydown = event => {
  if (event.key === "Enter") $("amount").blur();
};

/** Say what the page waits for. Screen readers announce this, but not every new price. */
function wait(text) {
  busy = text;
  $("when").ariaLive = "polite";
  $("when").className = "";
  $("when").textContent = text;
}

/** Say what the price does and what comes next. */
function drawStatus() {
  if (busy || playing) return;
  $("when").ariaLive = "off";
  const now = new Date(),
    opening = new Date(data.opening) > now;
  if (data.result !== null) return ($("when").textContent = "");
  const next = opening ? `Opens in ${until(data.opening)}` : `Closes in ${until(data.closing)}`;
  const lost = now - heard > 15000;
  $("when").className = lost ? "" : "idle";
  $("when").textContent =
    new Date(data.closing) < now
      ? data.asset === "NDX"
        ? "Waiting for the official close"
        : `Closed at ${clock(data.closing)}`
      : lost
        ? `No live price since ${moment(data.tick?.[0] ?? data.price.at(-1)[0])}`
        : next;
}

/** Draw one block for each result. */
function strip(id, looks) {
  if ($(id).dataset.looks === looks.join()) return;
  $(id).dataset.looks = looks.join();
  $(id).replaceChildren(...looks.map(look => make("i", "", look)));
}

/** Say what kind of move it is: smaller than on 3 of 10 days, on 1 of 10, or rarer. */
function kind(asset, move) {
  const [some, few] = past.limits?.[asset]?.[new Date(live?.time ?? data.at) < new Date(data.nine) ? "nights" : "days"] ?? [];
  return some === undefined ? "" : Math.abs(move) <= some ? "Normal" : Math.abs(move) <= few ? "Larger than usual" : "Unusual";
}

/** List all stocks and markets, the most unusual first. The order stays while the page is open, so that they can be tapped at any time. */
function drawMarkets() {
  if (location.hash !== "#markets") return;
  const own = data.price.map(one => one[1]),
    all = { ...data.others, [data.name]: data.result === null ? [...own, data.tick?.[1] ?? own.at(-1)] : own },
    asset = name => Object.keys(names).find(id => names[id] === name),
    rare = name => Math.abs(all[name].at(-1)) / (past.limits?.[asset(name)]?.days[1] ?? Infinity);
  if (ranked?.day !== data.day)
    ranked = { day: data.day, rows: Object.keys(all).filter(name => all[name]?.length).sort((a, b) => rare(b) - rare(a)) };
  const { rows } = ranked,
    lines = $("others"),
    kinds = rows.map(name => kind(asset(name), all[name].at(-1))),
    known = kinds.filter(Boolean);
  if ([...lines.children].map(line => line.dataset.name).join() !== rows.join())
    lines.replaceChildren(
      ...rows.map(name => {
        const id = asset(name),
          line = make("li"),
          row = make(id ? "button" : "div");
        line.dataset.name = name;
        row.append(make("b", name), make("span"), make("b"), make("small"), make("small"));
        if (id)
          row.onclick = () => {
            change(id);
            location.hash = "";
          };
        line.append(row);
        return line;
      }),
    );
  say("title", data.day === past.coming ? "Markets" : `Markets, ${label(data.day)}`);
  say("odd", `${known.filter(one => one === "Unusual").length} of ${known.length}`);
  strip("signs", known.map(one => ({ Normal: "calm", Unusual: "" })[one] ?? "some"));
  rows.forEach((name, i) => {
    const row = lines.children[i].firstChild,
      [, line, cost, word, move] = row.children,
      last = all[name].at(-1),
      close = name === data.name ? data.close : data.day === past.coming ? past.closes?.[asset(name)] : null;
    row.ariaCurrent = name === data.name;
    line.innerHTML = spark(all[name]);
    line.className = move.className = last < 0 ? "down" : "up";
    cost.textContent = close ? price({ close }, last) : "";
    word.textContent = kinds[i];
    word.className = kinds[i] === "Unusual" ? "rare" : "";
    move.textContent = signed(last);
    row.className = close ? "" : kinds[i] ? "half" : "plain";
  });
}

/** Redraw everything for the session on screen. */
function draw(fresh = false) {
  $("name").textContent = data.name;
  $("asset").value = data.asset;
  $("day").textContent = label(data.day);
  const days = [past.coming, ...past.sessions.map(row => row.day).reverse()];
  if ($("date").length !== days.length || $("date").options[0].value !== days[0])
    $("date").replaceChildren(...days.map(day => new Option(label(day), day)));
  $("date").value = data.day;
  $("replay").hidden = !past.sessions.length;
  if (!follow()) document.title = TITLE;
  paint(fresh);
  drawStatus();
  drawMarkets();
  drawNews();
  drawRecord();
  drawProof();
  if (location.hash === "#portfolio") fetchQuotes();
}

/** Put the newest price into the session on screen. Until 9:00 the forecast itself moves with it. */
function follow() {
  const move = live?.moves[data.name];
  if (move === undefined || data.day !== past.coming || data.result !== null || live.time > data.closing) return false;
  // After a break the session just loaded can be newer than the last live price.
  if (new Date(live.time) < new Date(data.price.at(-1)?.[0] ?? data.at) - 15000) return false;
  if (live.time < data.nine) Object.assign(data, rebase(data, +new Date(live.time), move));
  data.tick = [live.time, move];
  Object.entries(data.others).forEach(([name, values]) => {
    if (live.moves[name] !== undefined) values.splice(-1, 1, live.moves[name]);
  });
  document.title = `${price(data, move)} ${data.name}, Heft`;
  return true;
}

/** Follow the newest prices. */
function listen() {
  source.listen(newest => {
    live = newest;
    heard = Date.now();
    if (!data || !follow()) return;
    extend();
    paint();
    drawMarkets();
    drawPortfolio();
  });
  setInterval(() => data && drawStatus(), 1000);
}

/** Play a finished session from the forecast to the close in ten seconds. */
async function replay() {
  if (playing) return stop();
  span = null;
  if (data.result === null) await load(data.asset, past.sessions.at(-1).day);
  if (data.result === null || busy) return;
  const me = (playing = performance.now()),
    from = +new Date(data.at),
    to = +new Date(data.closing),
    times = data.price.map(one => +new Date(one[0])),
    moves = data.price.map(one => one[1]);
  explain(false);
  $("more").ariaLabel = "Stop the replay";
  $("more").className = "stop";
  $("plot").onpointerleave();
  const step = now => {
    if (playing !== me) return;
    const time = from + ((to - from) * (now - me)) / 10000;
    if (time >= to) return stop();
    travel = [time, between(times, moves, time)];
    paint();
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** End the replay and show how the session closed. */
function stop() {
  playing = 0;
  travel = null;
  $("more").ariaLabel = "Chart, look and replay";
  $("more").className = "";
  paint();
  drawStatus();
}

/** Count the new stories and print the paper when it is open. */
function drawNews() {
  const count = data.stories.filter(one => one.time <= data.nine).length,
    late = data.day === past.coming ? data.stories.filter(one => one.time > opened) : [];
  $("fresh").textContent = late.length ? `${late.length} new` : "";
  if (location.hash !== "#news") return paper.close();
  const weight =
    data.asset === "NDX"
      ? `${count === 1 ? "1 story shifts" : `${count} stories shift`} the forecast by ${signed(data.shift)}.`
      : `Heft gives news about stocks no weight. On ${past.stocks.news.tested.toLocaleString("en")} company days, news from the day before improved nothing.`;
  paper.print(
    [...late, ...data.stories.filter(one => !late.includes(one))],
    late,
    `${weight}${data.exported && data.result === null ? ` Headlines until ${moment(data.exported)}.` : ""}`,
  );
}

/** List the past sessions, the latest first. The one on screen is marked. */
function drawRecord() {
  const hits = past.sessions.filter(inside).length,
    replays = past.sessions.filter(row => !row.live).length;
  say("rate", past.sessions.length ? `${Math.round((100 * hits) / past.sessions.length)}%` : "");
  say("hits", past.sessions.length ? `${hits} of ${past.sessions.length} closes landed inside the range. The goal is 80%. ${replays === past.sessions.length ? "All" : replays} are replays of past days.` : "No finished sessions yet.");
  $("strip").title = "One block for each day, hollow when the close missed the range.";
  strip("strip", past.sessions.map(row => (inside(row) ? "" : "missed")));
  const list = `${past.asset} ${past.coming} ${past.sessions.length}`;
  if (listed !== list) {
    // A few very large days would make all other lines tiny, so they end at the border.
    const sizes = past.sessions.map(row => Math.max(...[...row.edges, row.change].map(Math.abs))).sort((a, b) => a - b),
      most = sizes[Math.floor(0.9 * (sizes.length - 1))];
    $("sessions").replaceChildren(
      ...past.sessions
        .map(row => {
          const line = make("li"),
            button = make("button", short(row.day));
          button.insertAdjacentHTML("beforeend", bar(row, most));
          button.append(make("b", signed(row.change)));
          button.ariaLabel = `${date(row.day)}: closed ${signed(row.change)}, ${inside(row) ? "inside" : "outside"} the range${row.live ? ", written down in advance" : ""}`;
          button.dataset.day = row.day;
          if (row.live) button.className = "live";
          button.onclick = () => {
            span = null;
            load(data.asset, row.day);
            location.hash = "";
          };
          line.append(button);
          return line;
        })
        .reverse(),
    );
    listed = list;
  }
  document.querySelectorAll("#sessions button").forEach(one => {
    one.ariaCurrent = one.dataset.day === data.day;
  });
}

/** The address says which page is open, CSS shows it. */
function mark() {
  const words = [...document.querySelectorAll("nav a")],
    before = words.find(one => one.ariaExpanded === "true");
  words.forEach(one => {
    one.ariaExpanded = one.hash === (location.hash === "#proof" ? "#record" : location.hash);
  });
  if (!document.querySelector("section:target")) before?.focus();
  if (location.hash !== "#portfolio") $("ticket").close();
  if (location.hash === "#portfolio") say("title", "Portfolio");
  if (location.hash === "#markets") ranked = null;
  if (!data) return;
  if (location.hash === "#portfolio") {
    drawPortfolio();
    fetchQuotes();
  }
  if (before?.hash === "#news" && data.day === past.coming) opened = newest();
  drawNews();
  drawRecord();
  drawMarkets();
}

/** Put the line under the pointer and the values above it, inside the chart. While it is there the chart also shows its scales. */
function place(x) {
  const box = $("tip");
  box.hidden = $("cross").hidden = false;
  $("plot").className = "pointed";
  $("cross").style.left = `${x}px`;
  box.style.left = `${Math.max(0, Math.min(x - box.offsetWidth / 2, $("plot").clientWidth - box.offsetWidth))}px`;
}

/** Say how likely the close is above a move, in words that never promise certainty. */
function odds(move) {
  const chance = 100 * (1 - between(data.levels.map(part => view.limit(part)), data.levels, move));
  return chance < 1.5 ? "Under 2%" : chance > 98.5 ? "Over 98%" : `${Math.round(chance)}%`;
}

/** Read the chart under the pointer. Where the session already has a price, show what the forecast was then. */
function point(event) {
  if (!grid || playing) return;
  const area = $("plot").getBoundingClientRect(),
    x = event.clientX - area.left,
    column = Math.floor(x / grid.cell);
  if (column < 0 || column >= grid.columns) return $("plot").onpointerleave();
  const y = Math.max(0, Math.min(1, (event.clientY - area.top - TOP) / (area.height - TOP - FOOT))),
    time = grid.time(column),
    known = time <= grid.known.at(-1)[0],
    reach = (0.6 * (grid.time(grid.night - 1) - grid.time(0))) / grid.night;
  const times = grid.known.map(one => one[0]),
    moves = grid.known.map(one => one[1]),
    real = known ? between(times, moves, time) : null;
  const before = travel?.[0];
  travel = known && column >= grid.night ? [time, real] : null;
  if (before !== travel?.[0]) paint();
  const near = data.stories.filter(story => Math.abs(new Date(story.time) - time) <= reach),
    plan = data.events.find(one => Math.abs(new Date(one.time) - time) <= reach);
  const box = $("tip");
  box.replaceChildren(document.createTextNode(moment(time)));
  if (known) box.append(make("b", `${price(data, real)}  ${signed(real)}`));
  else {
    // In the forecast the height of the pointer is a price, and the question is how likely the close is above it.
    const move = grid.high - (grid.high - grid.low) * y;
    box.replaceChildren(make("b", odds(move)), document.createTextNode(` chance to close above ${price(data, move)}`));
    $("level").style.top = `${TOP + y * (area.height - TOP - FOOT)}px`;
  }
  $("level").hidden = known;
  if (plan) box.append(make("div", plan.title));
  if (near.length) box.append(make("div", near[0].title + (near.length > 1 ? ` and ${near.length - 1} more` : "")));
  place((column + 0.5) * grid.cell - 1);
  if (known) return;
  $("cross").hidden = true;
  $("plot").className = "";
}
$("plot").onpointerleave = () => {
  $("plot").className = "";
  $("tip").hidden = $("cross").hidden = $("level").hidden = true;
  if ((!travel && !picked) || playing || span) return;
  picked = travel = null;
  paint();
};

const percent = one => `${(100 * one[0]).toFixed(0)}%`;

/** Write a table that compares Heft with simple forecasts. */
function compare(scores, title, names) {
  const rows = Object.entries(names).map(
    ([name, label]) =>
      `<tr><td>${label}</td><td>${percent(scores[name].inside)}</td><td>${scores[name].penalty[0].toFixed(2)}</td></tr>`,
  );
  return `<table><tr><th>${title}</th><th>inside</th><th>penalty</th></tr>${rows.join("")}</table>`;
}

/** Write a table of the range at every full hour of the session. */
function byHour(during) {
  const rows = Object.entries(during)
    .filter(([hour]) => hour.includes(":"))
    .map(
      ([hour, one]) =>
        `<tr><td>${hour}</td><td>${percent(one.Heft.inside)}</td><td>${one.Heft.penalty[0].toFixed(2)}</td><td>${one["shrinking evenly"].penalty[0].toFixed(2)}</td></tr>`,
    );
  return `<table><tr><th>New York time</th><th>inside</th><th>penalty</th><th>if it shrank evenly</th></tr>${rows.join("")}</table>`;
}

/** Say which forecasts were made in advance. */
function written() {
  const count = past.sessions.filter(row => row.live).length;
  return `${count ? `${count} ${count === 1 ? "forecast was" : "forecasts were"} written down before the opening, the others are` : "All past forecasts are"} replays from what was known at 9:00 in New York.`;
}

/** Explain the tests of the asset on screen. */
function drawProof() {
  if ($("tests").dataset.asset === data.asset) return;
  $("tests").dataset.asset = data.asset;
  $("tests").innerHTML = data.asset === "NDX" ? proveIndex() : proveStocks();
}

/** Explain the tests of the rule that all stocks share. */
function proveStocks() {
  const { 2026: now, "2010 to 2023": before, "during the session, 2026": during, portfolio, "chances, 2026": chances } = past.stocks,
    strong = "recent price swings and the overnight move",
    beaten = before["stocks where Heft has a lower penalty"],
    count = number => number.toLocaleString("en"),
    names = {
      Heft: "Heft",
      [strong]: "Recent swings and the night",
      "recent price swings": "Recent swings",
      "volatility index, scaled": "Volatility index, scaled",
      "same range every day": "Same range daily",
    };
  const sizes = Object.entries(before["by size of the overnight move, 1 is a usual day"]).map(
    ([size, one]) =>
      `<tr><td>${size[0].toUpperCase()}${size.slice(1)}</td><td>${count(one["stock days"])}</td><td>${percent(one.inside)}</td></tr>`,
  );
  return `<p class="large">${percent(now.Heft.inside)}</p><p>of closes were inside in 2026. The goal is 80%. A lower penalty is better.</p>
    ${compare(now, `${count(now["stock days"])} stock days`, names)}
    <details><summary>2010 to 2023</summary>${compare(before, `${count(before["stock days"])} stock days`, names)}<p>Heft won for ${beaten[strong]} of ${before.stocks} companies against the best simple rule and for ${beaten["recent price swings"]} against recent swings alone.</p></details>
    <details><summary>Large overnight moves</summary><table><tr><th>Times a usual day</th><th>stock days</th><th>inside</th></tr>${sizes.join("")}</table><p>After a large fall the price fell further on ${percent(before["fell further after a large fall overnight"])} of days, so about a coin flip.</p></details>
    <details><summary>Chance of a price</summary><table><tr><th>Heft says</th><th>it happened</th></tr>${Object.entries(chances)
      .reverse()
      .map(([said, real]) => `<tr><td>${said}%</td><td>${real.toFixed(1)}%</td></tr>`)
      .join("")}</table><p>Closes above a price on ${count(now["stock days"])} stock days of 2026.</p></details>
    <details><summary>Portfolio</summary><table><tr><th>Stocks owned</th><th>inside</th><th>single ranges added up</th></tr>${Object.entries(portfolio["2026"])
      .map(([size, one]) => `<tr><td>${size}</td><td>${percent([one.inside])}</td><td>${percent([one["ranges simply added"]])}</td></tr>`)
      .join("")}</table><p>200 random portfolios of each size in 2026. How much stocks move together, a correlation of ${portfolio.correlation}, was learned until 2023.</p></details>
    <details><summary>During the session</summary>${byHour(during)}<p>${count(during["stock days"])} stock days of 2026.</p></details>
    <details><summary>How it was tested</summary><p>The penalty counts width and misses, so lower is better. All stocks share one rule that learned until 2023 and never saw 2026.</p><p>${written()} Stock closes are the price of the contract at the close.</p></details>`;
}

/** Explain the tests of the Nasdaq 100. */
function proveIndex() {
  const trades = past.trades["2008 to 2020"],
    { range, direction, "during the session, 2026": during } = past.tests,
    names = {
      Heft: "Heft",
      "volatility index, scaled": "Volatility index, scaled",
      "volatility index as it is": "Volatility index as it is",
      "same range every day": "Same range daily",
      "recent price swings": "Recent swings",
    };
  const table = scores => compare(scores, `${scores.sessions.toLocaleString("en")} sessions`, names);
  return `<p class="large">${percent(range["2026"].Heft.inside)}</p><p>of closes were inside in 2026. The goal is 80%. A lower penalty is better.</p>
    ${table(range["2026"])}
    <details><summary>2010 to 2020</summary>${table(range["2010 to 2020"])}<p>Misses are as frequent as promised (Kupiec test, p = ${range["2010 to 2020"]["coverage tests"]["as frequent as promised"].toFixed(2)}) and do not follow each other (Christoffersen test, p = ${range["2010 to 2020"]["coverage tests"].independent.toFixed(2)}).</p></details>
    <details><summary>During the session</summary>${byHour(during)}<p>${during.sessions} sessions of 2026.</p></details>
    <details><summary>Direction and trading</summary><p>The direction was right ${percent(direction["2026"].right)} of the time. Expecting the overnight move to last was right ${percent(direction["2026"]["right, same as the overnight move"])}. News did not improve that.</p><p>A simulated trader who followed the direction from 2008 to 2020 lost ${Math.abs(trades["Heft's direction"]["return a year"])}% a year after costs. Holding earned ${trades["Buy and hold"]["return a year"]}%.</p></details>
    <details><summary>How it was tested</summary><p>The penalty counts width and misses, so lower is better.</p><p>${written()}</p></details>`;
}

/** Ask for data. When there is no answer, say so and try again until the answer is no longer needed. */
async function ask(question, needed = () => true) {
  while (needed()) {
    try {
      return await question();
    } catch {
      if (needed()) wait("The data did not load. Trying again in 10 seconds");
      await new Promise(done => setTimeout(done, 10000));
    }
  }
}

/** Time of the latest headline. */
const newest = () => data.stories.reduce((latest, one) => (one.time > latest ? one.time : latest), data.start);

/** Open one session of an asset. Without a day it is the coming one, with a fresh record. */
async function load(asset, day) {
  const me = ++asked,
    mine = () => me === asked,
    known = past?.asset === asset ? past : null;
  wanted = { asset, day: day ?? known?.coming };
  busy = "";
  if (!data) $("name").textContent = names[asset];
  if (!known) wait(`Loading ${names[asset]}`);
  const record = day ? known : await ask(() => source.record(asset), mine);
  if (!mine()) return;
  wanted.day = day ?? record.coming;
  const answer = await ask(() => source.session(asset, wanted.day), mine);
  if (!mine()) return;
  if (playing) stop();
  const switched = data?.asset !== asset,
    same = !switched && data.day === answer.day;
  past = record;
  data = answer;
  busy = "";
  if (!same) {
    picked = travel = null;
  }
  if (switched) opened = null;
  // Headlines that arrive from now on are marked as new until the news were opened.
  if (data.day === past.coming) opened ??= newest();
  draw(!same);
  if (!same) writeAddress();
  if (switched)
    join().then(
      () => span && paint(),
      () => {}, // the next touch tries again
    );
}

/** Go some sessions back or ahead, also when the last one is still loading. */
function step(by) {
  if (wanted.asset !== past.asset) return;
  const days = [...past.sessions.map(one => one.day), past.coming],
    day = days[days.indexOf(wanted.day) + by];
  if (day) {
    span = null;
    load(past.asset, day);
  }
}

/** Switch to another asset and remember it. */
function change(asset) {
  if (playing) stop();
  memory.set("asset", asset);
  load(asset);
}

/** Keep the stock and a past day in the address, so that they can be shared. */
function writeAddress() {
  try {
    history.replaceState(
      null,
      "",
      `?stock=${data.asset}${data.day === past.coming ? "" : `&day=${data.day}`}${location.hash}`,
    );
  } catch {
    // Some embedded pages may not change their address.
  }
}

$("date").onchange = () => {
  span = null;
  load(data.asset, $("date").value);
};
/** Explain in one sentence what normal means here. */
function explain(open) {
  $("why").hidden = !open;
  $("mood").ariaExpanded = open;
}
$("mood").onclick = () => explain($("why").hidden);
$("more").onclick = () => (playing ? stop() : $("options").showModal());
$("options").onclick = event => {
  if (event.target === $("options")) $("options").close();
};
$("replay").onclick = () => {
  $("options").close();
  replay();
};
/** Write the newest moves into the list of stocks, just before it opens. */
$("asset").onpointerdown = $("asset").onfocus = () => {
  for (const option of $("asset").options) {
    const move = live?.moves[names[option.value]];
    option.text = names[option.value] + (move === undefined ? "" : `  ${signed(move, 1)}`);
  }
};
$("asset").onchange = () => change($("asset").value);
$("turn-back").onclick = () => paper.turn(-1);
$("turn").onclick = () => paper.turn(1);
document.querySelectorAll("nav a").forEach(one => {
  one.onclick = () => {
    if (one.hash === location.hash) {
      location.hash = "";
      return false;
    }
  };
});
document.onkeydown = event => {
  if (document.querySelector("dialog[open]")) return;
  if (event.key === "Escape" && location.hash) location.hash = "";
  if (!data || event.altKey || event.ctrlKey || event.metaKey || /INPUT|SELECT/.test(event.target.tagName)) return;
  const go = location.hash === "#news" ? paper.turn : step;
  if (event.key === "ArrowLeft") go(-1);
  if (event.key === "ArrowRight") go(1);
};
window.onhashchange = () => {
  mark();
  // The address before may name another stock.
  if (data && location.search) writeAddress();
};
window.onresize = () => {
  tall = 0;
};
/** Let the buttons of a group choose one value. */
function choose(group, value, act) {
  const buttons = [...$(group).querySelectorAll("button")],
    show = value => buttons.forEach(one => (one.ariaPressed = one.value === value));
  buttons.forEach(one => {
    one.onclick = () => {
      show(one.value);
      act(one.value);
    };
  });
  show(value);
}
choose("kinds", settings.chart, kind => {
  settings.chart = kind;
  memory.set("chart", kind);
  if (data) paint();
});
/** Switch between light and dark. */
function dress(look) {
  document.documentElement.dataset.look = look;
  document.querySelectorAll('img[src^="logo.svg"]').forEach(one => (one.src = look === "dark" ? "logo.svg#dark" : "logo.svg"));
}
choose("looks", document.documentElement.dataset.look ?? "light", look => {
  dress(look);
  memory.set("look", look);
});
dress(document.documentElement.dataset.look ?? "light");
mark();
new ResizeObserver(() => data && paint()).observe($("plot"));
new ResizeObserver(() => data && drawNews()).observe($("book"));

(async () => {
  names = await ask(source.assets);
  $("asset").replaceChildren(...Object.entries(names).map(([asset, name]) => new Option(name, asset)));
  amount = readAmount(memory.get("amount") ?? "") ?? amount;
  $("amount").onblur();
  const link = new URLSearchParams(location.search),
    linked = link.get("stock")?.toUpperCase(),
    day = link.get("day"),
    first = [linked, memory.get("asset"), "NVDA"].find(asset => Object.hasOwn(names, asset ?? ""));
  $("asset").value = first ?? Object.keys(names)[0];
  listen();
  await load($("asset").value);
  if (past.sessions.some(one => one.day === day)) load(data.asset, day);
  setInterval(() => {
    if (!document.hidden && !busy && wanted.asset === data.asset && wanted.day === past.coming) load(data.asset);
  }, 60000);
})();
