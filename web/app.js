const $ = id => document.getElementById(id);
let past = null,
  data = null,
  grid = null,
  picked = null,
  asked = 0,
  listed = null,
  wanted = null,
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
const paint = (fresh = false) => {
  grid = drawChart($("chart"), data, picked, fresh);
};

/** Redraw everything for the session on screen. */
function draw(fresh = false) {
  const now = new Date(),
    done = data.result !== null;
  $("day").textContent = `, ${short(data.day)}`;
  $("when").textContent = done
    ? ""
    : new Date(data.opening) > now
      ? `Opens in ${until(data.opening)}`
      : new Date(data.closing) > now
        ? `Closes in ${until(data.closing)}`
        : "Waiting for the official close";
  $("back").disabled = data.day === past.sessions[0]?.day;
  $("next").disabled = $("live").disabled = data.day === past.coming;
  $("night").textContent =
    `The Nasdaq 100 moved ${signed(data.gap)} overnight. A usual day moves \u00b1${data.usual.toFixed(1)}%. The chance of a rise ${data.result === null ? "is" : "was"} ${Math.round(100 * data.chance)}%. The others since the last close:`;
  paint(fresh);
  drawNews();
  $("others").replaceChildren(
    ...Object.entries(data.others).map(([name, values]) => {
      const line = make("li", name);
      line.insertAdjacentHTML("beforeend", spark(values));
      line.append(make("b", signed(values.at(-1))));
      return line;
    }),
  );
  drawRecord();
}

/** List the stories of the night, first the five that matter most. Pointing at one marks its time in the chart. */
function drawNews() {
  const count = data.stories.length,
    events = data.events.map(one => `${one.title.replace(/ [mqy]\/[mqy]$/, "")} at ${clock(one.time)}`);
  $("shift").textContent =
    `${count === 1 ? "1 story shifts" : `${count} stories shift`} the forecast by ${signed(data.shift)}.${events.length ? ` US data today: ${events.join(", ")}.` : ""}`;
  $("more").textContent = `Show all ${count}`;
  $("more").hidden = all || count < 6;
  const stories = all ? data.stories : data.stories.slice(0, 5),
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
  if (data) drawRecord();
}

/** Read the chart under the pointer. */
$("plot").onpointermove = event => {
  if (!grid) return;
  const x = event.clientX - $("plot").getBoundingClientRect().left,
    column = Math.floor(x / grid.cell);
  if (column < 0 || column >= grid.columns) return $("plot").onpointerleave();
  const y = event.clientY - $("plot").getBoundingClientRect().top,
    time = grid.time(column),
    ahead = column >= grid.night,
    reach = (0.6 * (grid.time(grid.night - 1) - grid.time(0))) / grid.night;
  const real =
    time <= grid.known.at(-1)[0]
      ? between(
          grid.known.map(one => one[0]),
          grid.known.map(one => one[1]),
          time,
        )
      : null;
  const near = data.stories.filter(story => Math.abs(new Date(story.time) - time) <= reach),
    plan = data.events.find(one => Math.abs(new Date(one.time) - time) <= reach);
  const box = $("tip");
  box.replaceChildren(document.createTextNode(moment(time)));
  if (real !== null) box.append(make("b", `${price(data, real)}  ${signed(real)}`));
  if (ahead) {
    const share = (column - grid.night + 1) / (grid.columns - grid.night);
    box.append(
      make("div", `8 of 10: ${price(data, limit(data, share, 0.1))} to ${price(data, limit(data, share, 0.9))}`),
    );
  }
  if (plan) box.append(make("div", plan.title));
  if (near.length) box.append(make("div", near[0].title + (near.length > 1 ? ` and ${near.length - 1} more` : "")));
  box.hidden = $("cross").hidden = false;
  $("cross").style.left = `${(column + 0.5) * grid.cell - 2}px`;
  box.style.left = `${x > $("plot").clientWidth / 2 ? x - box.offsetWidth - 16 : x + 16}px`;
  box.style.top = `${Math.min(y + 16, $("plot").clientHeight - box.offsetHeight - 8)}px`;
};
$("plot").onpointerleave = () => {
  $("tip").hidden = $("cross").hidden = true;
};

/** Explain the long tests and the chart. */
function drawProof() {
  const { range, direction } = past.tests,
    share = one => `${(100 * one[0]).toFixed(0)}%`,
    names = {
      Heft: "Heft",
      "volatility index as it is": "Volatility index",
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
    <p>The penalty counts width and misses, so lower is better. Heft has the lowest.</p>
    <p>The direction is nothing special: right ${share(direction["2026"].right)} of the time, while expecting the overnight move to last was right ${share(direction["2026"]["right, same as the overnight move"])}. News did not improve that.</p>
    <p>${live ? `${live} forecasts were written down before the opening, the others are` : "All past forecasts are"} replays from what was known at 9:00 in New York. The overnight move is already in the price at the opening, so this is no way to make money.</p>
    <details><summary>2010 to 2020</summary>${table(range["2010 to 2020"])}</details>
    <details><summary>How to read the chart</summary><p>Black is the real price. Pink holds 8 of 10 possible prices, the darker parts 5 and 2 of 10. The column at the right edge shows 50 possible closes, dark above the last close and light below it. Prices come from a contract that trades day and night, also on weekends. Times are in your time zone.</p></details>`;
}

/** Ask the server. When it does not answer, say so and try again until the answer is no longer needed. */
async function ask(address, needed = () => true) {
  while (needed()) {
    try {
      const reply = await fetch(address);
      if (reply.ok) return await reply.json();
    } catch {
      /* no connection, same as a bad answer */
    }
    if (needed()) $("when").textContent = "The data did not load. Trying again in 10 seconds";
    await new Promise(done => setTimeout(done, 10000));
  }
}

/** Open one session. */
async function load(day) {
  const me = ++asked;
  wanted = day;
  const answer = await ask(`/api/session?day=${day}`, () => me === asked);
  if (me !== asked) return;
  const same = data?.day === day,
    stepping = document.activeElement.parentElement?.tagName === "HEADER";
  data = answer;
  if (!same) {
    picked = null;
    all = false;
  }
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
  past = await ask("/api/record");
  drawProof();
  await load(past.coming);
  setInterval(async () => {
    const following = () => !document.hidden && wanted === past.coming;
    if (!following()) return;
    const latest = await ask("/api/record", following);
    if (!latest || !following()) return;
    past = latest;
    load(past.coming);
  }, 60000);
})();
