const $ = id => document.getElementById(id);
let past = null,
  data = null,
  grid = null,
  picked = null,
  asked = 0,
  listed = null,
  wanted = null,
  live = null,
  heard = 0,
  travel = null,
  playing = 0,
  view = null,
  opened = null,
  shown = null,
  all = false;

const make = (tag, text = "", name = "") =>
  Object.assign(document.createElement(tag), { textContent: text, className: name });
const signed = (move, digits = 2) =>
  `${+move.toFixed(digits) === 0 ? "" : move < 0 ? "\u2212" : "+"}${Math.abs(move).toFixed(digits)}%`;
const date = day =>
  new Date(`${day}T12:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
const short = day =>
  new Date(`${day}T12:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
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

const inside = row => row.edges[0] <= row.change && row.change <= row.edges[4];
/** Look at the session from the moment under the pointer, from now while it runs, or from 9:00. */
function paint(fresh = false) {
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
}

/** Say what the price does and what comes next. */
function drawStatus() {
  const now = new Date(),
    opening = new Date(data.opening) > now;
  if (data.result !== null) return ($("when").textContent = "");
  const next = opening ? `Opens in ${until(data.opening)}` : `Closes in ${until(data.closing)}`;
  $("when").textContent =
    new Date(data.closing) < now
      ? "Waiting for the official close"
      : now - heard > 15000
        ? `${next}. No live price, last one from ${moment(data.tick?.[0] ?? data.price.at(-1)[0])}`
        : `${price(data, live.move)} now. ${next}`;
}

/** Show what other markets do. */
function drawMarkets() {
  $("night").textContent =
    `The Nasdaq 100 moved ${signed(data.gap)} overnight. A usual day moves \u00b1${data.usual.toFixed(1)}%. The others since the last close:`;
  $("others").replaceChildren(
    ...Object.entries(data.others).map(([name, values]) => {
      const line = make("li", name);
      line.insertAdjacentHTML("beforeend", spark(values));
      line.append(make("b", signed(values.at(-1))));
      return line;
    }),
  );
}

/** Redraw everything for the session on screen. */
function draw(fresh = false) {
  $("day").textContent = `, ${short(data.day)}`;
  $("back").disabled = data.day === past.sessions[0]?.day;
  $("next").disabled = $("live").disabled = data.day === past.coming;
  if (live) follow();
  paint(fresh);
  drawStatus();
  drawMarkets();
  drawNews();
  drawRecord();
}

/** Put the newest price into the session on screen. Until 9:00 the forecast itself moves with it. */
function follow() {
  if (data.day !== past.coming || data.result !== null || live.time > data.closing) return false;
  if (live.time < data.nine) Object.assign(data, rebase(data, +new Date(live.time)), { gap: live.move });
  data.tick = [live.time, live.move];
  Object.entries(live.others).forEach(([name, move]) => data.others[name].splice(-1, 1, move));
  return true;
}

/** Follow the newest prices. */
function listen() {
  source.listen(newest => {
    live = newest;
    heard = Date.now();
    if (!data || !follow()) return;
    paint();
    drawMarkets();
    document.title = `${price(data, live.move)} Heft`;
  });
  setInterval(() => data && !playing && drawStatus(), 1000);
}

/** Play a finished session from the forecast to the close in ten seconds. */
async function replay() {
  if (playing) return stop();
  if (data.result === null) await load(past.sessions.at(-1).day);
  const me = (playing = performance.now()),
    from = +new Date(data.at),
    to = +new Date(data.closing),
    times = data.price.map(one => +new Date(one[0])),
    moves = data.price.map(one => one[1]);
  $("replay").textContent = "Stop";
  $("plot").onpointerleave();
  const step = now => {
    if (playing !== me) return;
    const time = from + ((to - from) * (now - me)) / 10000;
    if (time >= to) return stop();
    travel = [time, between(times, moves, time)];
    paint();
    $("when").textContent = `${moment(time)}, ${price(data, travel[1])}`;
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** End the replay and show how the session closed. */
function stop() {
  playing = 0;
  travel = null;
  $("replay").textContent = "Replay";
  paint();
  drawStatus();
}

/** List the stories of the night, first the five that matter most. Pointing at one marks its time in the chart. */
function drawNews() {
  const count = data.stories.filter(one => one.time <= data.nine).length,
    events = data.events.map(one => `${one.title.replace(/ [mqy]\/[mqy]$/, "")} at ${clock(one.time)}`);
  $("shift").textContent =
    `${count === 1 ? "1 story shifts" : `${count} stories shift`} the forecast by ${signed(data.shift)}.${events.length ? ` US data today: ${events.join(", ")}.` : ""}${data.exported && data.result === null ? ` Headlines until ${moment(data.exported)}.` : ""}`;
  $("more").textContent = `Show all ${data.stories.length}`;
  $("more").hidden = all || data.stories.length < 6;
  const late = data.day === past.coming ? data.stories.filter(one => one.time > opened) : [];
  $("fresh").textContent = late.length ? `${late.length} new` : "";
  const sorted = [...late, ...data.stories.filter(one => !late.includes(one))],
    stories = all ? sorted : sorted.slice(0, 5),
    text = JSON.stringify(stories);
  if (text === shown) return;
  shown = text;
  $("stories").replaceChildren(
    ...stories.map(story => {
      const line = make("li"),
        link = make("a", story.title);
      if (/^https?:/.test(story.url))
        Object.assign(link, { href: story.url, target: "_blank", rel: "noopener noreferrer" });
      line.append(
        link,
        make("span", `${story.source}, ${moment(story.time)}`),
        make(
          "span",
          `Sounds ${story.tone > 0.1 ? "good" : story.tone < -0.1 ? "bad" : "neutral"}${story.move === null ? "" : `, price ${signed(story.move)} half an hour later`}`,
        ),
      );
      const mark = on => () => {
        picked = on ? story : null;
        paint();
      };
      line.onmouseenter = link.onfocus = mark(true);
      line.onmouseleave = link.onblur = mark(false);
      return line;
    }),
  );
}

/** List the past sessions, the latest first. The one on screen is marked. */
function drawRecord() {
  const hits = past.sessions.filter(inside).length;
  $("hits").textContent =
    `${hits} of the last ${past.sessions.length} closes landed inside, ${Math.round((100 * hits) / past.sessions.length)}%. The target is 80%. The block is the real close, hollow when it missed.${past.sessions.some(row => row.live) ? " A dot marks forecasts written down before the opening." : ""}`;
  if (listed !== past.coming) {
    const most = Math.max(...past.sessions.flatMap(row => [...row.edges, row.change].map(Math.abs)));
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
          button.onclick = () => load(row.day);
          line.append(button);
          return line;
        })
        .reverse(),
    );
    listed = past.coming;
  }
  document.querySelectorAll("#sessions button").forEach(one => {
    one.ariaCurrent = one.dataset.day === data.day;
    if (one.dataset.day === data.day) one.scrollIntoView({ block: "nearest" });
  });
}

/** The address says which drawer is open, CSS shows it. */
function mark() {
  const words = [...document.querySelectorAll("footer a")],
    before = words.find(one => one.ariaExpanded === "true");
  words.forEach(one => {
    one.ariaExpanded = one.hash === location.hash;
  });
  if (!document.querySelector("section:target")) before?.focus();
  if (!data) return;
  if (before?.hash === "#news" && data.day === past.coming) opened = newest();
  drawNews();
  drawRecord();
}

/** Read the chart under the pointer. Where the session already has a price, show what the forecast was then. */
$("plot").onpointermove = event => {
  if (!grid || playing) return;
  const area = $("plot").getBoundingClientRect(),
    x = event.clientX - area.left,
    y = event.clientY - area.top,
    column = Math.floor(x / grid.cell);
  if (column < 0 || column >= grid.columns) return $("plot").onpointerleave();
  const time = grid.time(column),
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
  else
    box.append(make("div", `8 of 10: ${price(data, view.limit(0.1, time))} to ${price(data, view.limit(0.9, time))}`));
  if (plan) box.append(make("div", plan.title));
  if (near.length) box.append(make("div", near[0].title + (near.length > 1 ? ` and ${near.length - 1} more` : "")));
  box.hidden = $("cross").hidden = false;
  $("cross").style.left = `${(column + 0.5) * grid.cell - 2}px`;
  box.style.left = `${x > area.width / 2 ? x - box.offsetWidth - 16 : x + 16}px`;
  box.style.top = `${Math.min(y + 16, area.height - box.offsetHeight - 8)}px`;
};
$("plot").onpointerleave = () => {
  $("tip").hidden = $("cross").hidden = true;
  if (!travel || playing) return;
  travel = null;
  paint();
};

/** Explain the long tests and the chart. */
function drawProof() {
  const trades = past.trades["2008 to 2020"],
    { range, direction, "during the session, 2026": during } = past.tests,
    share = one => `${(100 * one[0]).toFixed(0)}%`,
    names = {
      Heft: "Heft",
      "volatility index, scaled": "Volatility index, scaled",
      "volatility index as it is": "Volatility index as it is",
      "same range every day": "Same range daily",
      "recent price swings": "Recent swings",
    };
  const table = scores =>
    `<table><tr><th>${scores.sessions.toLocaleString("en")} sessions</th><th>inside</th><th>penalty</th></tr>${Object.entries(
      names,
    )
      .map(
        ([name, label]) =>
          `<tr><td>${label}</td><td>${share(scores[name].inside)}</td><td>${scores[name].penalty[0].toFixed(2)}</td></tr>`,
      )
      .join("")}</table>`;
  const live = past.sessions.filter(row => row.live).length;
  $("tests").innerHTML =
    `<p>In 2026, ${share(range["2026"].Heft.inside)} of closes landed inside the range. The target is 80%.</p>
    ${table(range["2026"])}
    <p>Misses are as frequent as promised (Kupiec test, p = ${range["2010 to 2020"]["coverage tests"]["as frequent as promised"].toFixed(2)}) and do not follow each other (Christoffersen test, p = ${range["2010 to 2020"]["coverage tests"].independent.toFixed(2)}) in 2010 to 2020.</p>
    <p>The penalty counts width and misses, so lower is better. Heft has the lowest.</p>
    <p>During the session the range follows the price and narrows. In ${during.sessions} sessions of 2026 it held:</p>
    <table><tr><th>New York time</th><th>inside</th><th>penalty</th><th>if it shrank evenly</th></tr>${Object.entries(
      during,
    )
      .filter(([hour]) => hour !== "sessions")
      .map(
        ([hour, one]) =>
          `<tr><td>${hour}</td><td>${share(one.Heft.inside)}</td><td>${one.Heft.penalty[0].toFixed(2)}</td><td>${one["shrinking evenly"].penalty[0].toFixed(2)}</td></tr>`,
      )
      .join("")}</table>
    <p>The direction is nothing special: right ${share(direction["2026"].right)} of the time, while expecting the overnight move to last was right ${share(direction["2026"]["right, same as the overnight move"])}. News did not improve that.</p>
    <p>Trading on it does not pay. A simulated trader who followed the direction from 2008 to 2020 lost ${Math.abs(trades["Heft's direction"]["return a year"])}% a year after costs, while simply holding earned ${trades["Buy and hold"]["return a year"]}%.</p>
    <p>${live ? `${live} forecasts were written down before the opening, the others are` : "All past forecasts are"} replays from what was known at 9:00 in New York. The overnight move is already in the price at the opening, so this is no way to make money.</p>
    <details><summary>2010 to 2020</summary>${table(range["2010 to 2020"])}</details>
    <details><summary>How to read the chart</summary><p>Black is the real price. Pink holds 8 of 10 possible prices, the darker parts 5 and 2 of 10. After 9:00 in New York the pink part starts at the current price and the dashed lines keep the first forecast. Point at any moment of a session to see the range of that moment. Prices come from a contract that trades day and night, also on weekends. Times are in your time zone.</p></details>`;
}

/** Ask for data. When there is no answer, say so and try again until the answer is no longer needed. */
async function ask(question, needed = () => true) {
  while (needed()) {
    try {
      return await question();
    } catch {
      if (needed()) $("when").textContent = "The data did not load. Trying again in 10 seconds";
      await new Promise(done => setTimeout(done, 10000));
    }
  }
}

/** Time of the latest headline. */
const newest = () => data.stories.reduce((latest, one) => (one.time > latest ? one.time : latest), data.start);

/** Open one session. */
async function load(day) {
  const me = ++asked;
  wanted = day;
  const answer = await ask(
    () => source.session(day),
    () => me === asked,
  );
  if (me !== asked) return;
  if (playing) stop();
  const same = data?.day === day,
    stepping = document.activeElement.parentElement?.tagName === "HEADER";
  data = answer;
  if (!same) {
    picked = travel = null;
    all = false;
  }
  // Headlines that arrive from now on are marked as new until the news were opened.
  if (data.day === past.coming) opened ??= newest();
  draw(!same);
  if (stepping && document.activeElement.disabled !== false) $("back").focus();
}

/** Go some sessions back or ahead, also when the last one is still loading. */
function step(by) {
  const days = [...past.sessions.map(one => one.day), past.coming],
    day = days[days.indexOf(wanted) + by];
  if (day) load(day);
}

$("back").onclick = () => step(-1);
$("next").onclick = () => step(1);
$("replay").onclick = replay;
$("live").onclick = () => load(past.coming);
$("more").onclick = () => {
  all = true;
  drawNews();
  $("stories").children[5].querySelector("a").focus();
};
document.querySelectorAll("footer a").forEach(one => {
  one.onclick = () => {
    if (one.hash === location.hash) {
      location.hash = "";
      return false;
    }
  };
});
document.onkeydown = event => {
  if (event.key === "Escape" && location.hash) location.hash = "";
};
window.onhashchange = mark;
mark();
new ResizeObserver(() => data && paint()).observe($("plot"));

(async () => {
  past = await ask(source.record);
  drawProof();
  listen();
  await load(past.coming);
  setInterval(async () => {
    const following = () => !document.hidden && wanted === past.coming;
    if (!following()) return;
    const latest = await ask(source.record, following);
    if (!latest || !following()) return;
    past = latest;
    load(past.coming);
  }, 60000);
})();
