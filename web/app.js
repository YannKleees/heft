const $ = id => document.getElementById(id);
let past = null, data = null, grid = null, picked = null, asked = 0;

const make = (tag, text = "", name = "") => Object.assign(document.createElement(tag), { textContent: text, className: name });
const signed = (move, digits = 2) => `${+move.toFixed(digits) === 0 ? "" : move < 0 ? "\u2212" : "+"}${Math.abs(move).toFixed(digits)}%`;
const date = day => new Date(`${day}T12:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
const clock = time => new Date(time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const moment = time => `${new Date(time).toLocaleDateString("en-GB", { weekday: "short" })} ${clock(time)}`;
const level = move => Math.round(data.close * (1 + move / 100)).toLocaleString("en");

/** Say how long it takes until a moment. */
function until(time) {
  const minutes = Math.round((new Date(time) - Date.now()) / 60000), hours = Math.floor(minutes / 60);
  return hours >= 24 ? `${Math.floor(hours / 24)} d ${hours % 24} h` : hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

/** Fill a small field of 50 blocks. */
const field = (host, count) => host.replaceChildren(...Array.from({ length: 50 }, (_, i) => make("b", "", i < count ? "on" : "")));

/** Redraw everything for the session on screen. */
function draw(fresh = false) {
  const done = data.result !== null, size = Math.abs(data.gap) / data.usual, way = data.gap > 0 ? "higher" : "lower";
  $("title").textContent = `Nasdaq 100 forecast, ${date(data.day)}`;
  const night = size < 0.15 ? "A quiet night" : `${size < 0.6 ? "Slightly" : "Much"} ${way} overnight`;
  const state = done ? `Closed ${Math.abs(data.result)}% ${data.result < 0 ? "lower" : "higher"}` : new Date(data.opening) > new Date() ? `Opens in ${until(data.opening)}` : new Date(data.closing) > new Date() ? `Closes in ${until(data.closing)}` : "Waiting for the official close";
  const plan = !data.events ? "" : data.events.length ? `. US data at ${clock(data.events[0].time)}: ${data.events[0].title.replace(/ [mqy]\/[mqy]$/, "")}` : ". No major US data";
  $("when").textContent = `${night}. ${state}${plan}${data.written ? `. Written down at ${clock(data.written)}` : ""}`;
  $("range").textContent = `${level(data.edges[0])} to ${level(data.edges[4])}`;
  $("chance").textContent = `${Math.round(100 * data.chance)}%`;
  field($("meter"), data.closes.filter(move => move > 0).length);
  $("baseline").textContent = "Mostly repeats the overnight move";
  $("gap").textContent = signed(data.gap);
  $("usual").textContent = `A usual day moves \u00b1${data.usual.toFixed(1)}%`;
  const inside = past.sessions.filter(row => row.edges[0] <= row.change && row.change <= row.edges[4]).length, test = past.tests.range["2026"];
  $("hits").textContent = `${Math.round(100 * test.Heft.inside[0])}% of ${test.sessions}`;
  $("more").textContent = `Last ${past.sessions.length}: ${inside}. How good is it?`;
  grid = drawChart($("chart"), data, picked, fresh);
  drawNews();
  $("markets").replaceChildren(...Object.entries(data.others).map(([name, values]) => {
    const row = make("li", name); row.insertAdjacentHTML("beforeend", spark(values)); row.append(make("b", signed(values.at(-1)))); return row;
  }));
  drawRecord($("record"), past.sessions, data.day, load);
  const all = [...past.sessions.map(row => row.day), past.coming], here = all.indexOf(data.day);
  $("back").disabled = here < 1;
  $("next").disabled = $("live").disabled = here === all.length - 1;
  $("back").onclick = () => load(all[here - 1]);
  $("next").onclick = () => load(all[here + 1]);
}

/** List the stories of the night. Pointing at one marks its time in the chart. */
function drawNews() {
  $("count").textContent = `${data.stories.length} stories, they shift the forecast by ${signed(data.shift)}`;
  $("stories").replaceChildren(...data.stories.map(story => {
    const row = make("tr"), title = make("td"), link = make("a", story.title);
    if (/^https?:/.test(story.url)) Object.assign(link, { href: story.url, target: "_blank", rel: "noopener noreferrer" });
    title.append(link, make("span", `  ${story.source}${story.told > 1 ? `, told ${story.told} times` : ""}`));
    const sound = make("td"), tone = story.tone > 0.1 ? "up" : story.tone < -0.1 ? "down" : "";
    sound.append(make("span", tone === "up" ? "good" : tone === "down" ? "bad" : "neutral", tone));
    row.append(make("td", moment(story.time)), title, sound, make("td", signed(story.before)), make("td", story.move === null ? "" : signed(story.move)));
    const mark = on => () => { picked = on ? story : null; grid = drawChart($("chart"), data, picked, false); };
    row.onmouseenter = link.onfocus = mark(true);
    row.onmouseleave = link.onblur = mark(false);
    return row;
  }));
}

/** Read the chart under the pointer. */
$("plot").onpointermove = event => {
  if (!grid) return;
  const x = event.clientX - $("plot").getBoundingClientRect().left, column = Math.floor(x / grid.cell);
  if (column < 0 || column >= grid.columns) return $("plot").onpointerleave();
  const time = grid.time(column), ahead = column >= grid.night, reach = 0.6 * (grid.time(grid.night - 1) - grid.time(0)) / grid.night;
  const real = time <= grid.known.at(-1)[0] ? between(grid.known.map(one => one[0]), grid.known.map(one => one[1]), time) : null;
  const near = data.stories.filter(story => Math.abs(new Date(story.time) - time) <= reach), event2 = (data.events || []).find(one => Math.abs(new Date(one.time) - time) <= reach);
  const box = $("tip");
  box.replaceChildren(document.createTextNode(moment(time)));
  if (real !== null) box.append(make("b", `${level(real)}  ${signed(real)}`));
  if (ahead) {
    const place = (column - grid.night + 1) / (grid.columns - grid.night) * (data.spreads.length - 1), spread = between([...data.spreads.keys()], data.spreads, place);
    const edge = part => level(data.gap + data.shift * place / (data.spreads.length - 1) + spread * between(data.levels, data.shape, part));
    box.append(make("div", `8 of 10: ${edge(0.1)} to ${edge(0.9)}`));
  }
  if (event2) box.append(make("div", event2.title));
  if (near.length) box.append(make("div", near[0].title + (near.length > 1 ? ` and ${near.length - 1} more` : "")));
  box.hidden = $("cross").hidden = false;
  $("cross").style.left = `${(column + 0.5) * grid.cell - 2}px`;
  box.style.left = `${x > $("plot").clientWidth / 2 ? x - box.offsetWidth - 16 : x + 16}px`;
};
$("plot").onpointerleave = () => { $("tip").hidden = $("cross").hidden = true; };

/** Fill the window with the long tests. */
function drawProof() {
  const { range, direction } = past.tests, old = range["2010 to 2020"], now = range["2026"], share = one => `${(100 * one[0]).toFixed(0)}%`;
  const row = (label, name) => `<tr><td>${label}</td><td>${share(old[name].inside)}</td><td>${old[name].penalty[0].toFixed(2)}</td><td>${share(now[name].inside)}</td><td>${now[name].penalty[0].toFixed(2)}</td></tr>`;
  const live = past.sessions.filter(row => row.live).length;
  $("tests").innerHTML = `<p>The range is what Heft does well. It should hold 80% of closes. The penalty adds the width and every miss, so lower is better.</p>
    <table><tr><th></th><th>2010 to 2020</th><th>penalty</th><th>2026</th><th>penalty</th></tr>
      ${row("Heft", "Heft")}${row("Volatility index as it is", "volatility index as it is")}${row("Same range every day", "same range every day")}${row("Recent price swings", "recent price swings")}</table>
    <p>These are ${old.sessions.toLocaleString("en")} and ${now.sessions} sessions. The last ${past.sessions.length} were harder: ${past.sessions.filter(row => row.edges[0] <= row.change && row.change <= row.edges[4]).length} closes landed inside.</p>
    <p>The direction is nothing special. Heft was right ${share(direction["2026"].right)} of the time in 2026. Simply expecting the overnight move to last was right ${share(direction["2026"]["right, same as the overnight move"])}. News did not improve that in a measurable way.</p>
    <p>${live ? `${live} of the forecasts on this page were written down before the opening. The others are` : "All past forecasts on this page are"} replays from what was known at 9:00 in New York. This is no way to make money: the overnight move is already in the price at the opening.</p>`;
}

/** Ask the server. When it does not answer, say so and try again. */
async function ask(address) {
  for (;;) {
    try {
      const reply = await fetch(address);
      if (reply.ok) return await reply.json();
    } catch { /* no connection, same as a bad answer */ }
    $("when").textContent = "The data did not load. Trying again in 10 seconds";
    await new Promise(done => setTimeout(done, 10000));
  }
}

/** Open one session. */
async function load(day) {
  const me = ++asked, answer = await ask(`/api/session?day=${day}`);
  if (me !== asked) return;
  const same = data?.day === day;
  data = answer;
  if (!same) picked = null;
  draw(!same);
}

$("live").onclick = () => load(past.coming);
$("more").onclick = () => { drawProof(); $("proof").showModal(); };
$("close").onclick = () => $("proof").close();
new ResizeObserver(() => data && draw()).observe($("plot"));

(async () => {
  past = await ask("/api/record");
  await load(past.coming);
  setInterval(async () => {
    if (document.hidden || data.day !== past.coming) return;
    past = await ask("/api/record");
    load(past.coming);
  }, 60000);
})();
