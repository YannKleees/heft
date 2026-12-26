const $ = id => document.getElementById(id);
let past = null, data = null, top5 = [], picked = null, asked = 0;

const make = (tag, text = "", name = "") => Object.assign(document.createElement(tag), { textContent: text, className: name });
const signed = (move, digits = 2) => `${move < 0 ? "\u2212" : "+"}${Math.abs(move).toFixed(digits)}%`;
const date = day => new Date(`${day}T12:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
const clock = time => new Date(time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const moment = time => `${new Date(time).toLocaleDateString("en-GB", { weekday: "short" })} ${clock(time)}`;

/** Say how long it takes until a moment. */
function until(time) {
  const minutes = Math.round((new Date(time) - Date.now()) / 60000), hours = Math.floor(minutes / 60);
  return hours >= 24 ? `${Math.floor(hours / 24)} d ${hours % 24} h` : hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

/** Redraw everything for the session on screen. */
function draw(fresh = false) {
  const value = move => Math.round(data.close * (1 + move / 100)).toLocaleString("en"), last = data.fan.at(-1), done = data.result !== null;
  $("title").textContent = Math.abs(data.chance - 0.5) < 0.05 ? "No clear direction" : `Nasdaq ${Math.abs(data.chance - 0.5) < 0.15 ? "leans" : "likely to close"} ${data.chance > 0.5 ? "higher" : "lower"}`;
  const state = done ? `It closed ${Math.abs(data.result)}% ${data.result < 0 ? "lower" : "higher"}` : new Date(data.opening) > new Date() ? `Opens in ${until(data.opening)}` : new Date(data.closing) > new Date() ? `Closes in ${until(data.closing)}` : "Waiting for the official close";
  $("when").textContent = `${date(data.day)}. ${state}`;
  $("range").textContent = `${value(last[0])} to ${value(last[4])}`;
  $("chance").textContent = `${Math.round(100 * data.chance)}%`;
  $("meter").firstChild.style.width = `${100 * data.chance}%`;
  const facts = [["Since last close", signed(data.gap)], ["News shifts it", signed(data.shift)], ["Usual day", `\u00b1${data.usual.toFixed(1)}%`]];
  if (data.events) facts.push(["US data", data.events.length ? `${data.events[0].title.replace(/ [mqy]\/[mqy]$/, "")}, ${clock(data.events[0].time)}` : "none"]);
  $("facts").replaceChildren(...facts.map(([name, text]) => { const row = make("div"); row.append(make("dt", name), make("dd", text)); return row; }));
  drawNews(fresh);
  $("others").replaceChildren(...Object.entries(data.others).map(([name, values]) => {
    const cell = make("div"); cell.append(make("p", name), make("b", signed(values.at(-1)))); cell.insertAdjacentHTML("beforeend", spark(values)); return cell;
  }));
  const inside = past.sessions.filter(row => row.edges[0] <= row.change && row.change <= row.edges[4]).length;
  $("hits").textContent = `${inside} of ${past.sessions.length} in range`;
  drawRecord($("record"), past.sessions, data.day, load);
  const all = [...past.sessions.map(row => row.day), past.coming], here = all.indexOf(data.day);
  $("back").disabled = here < 1;
  $("next").disabled = $("live").disabled = here === all.length - 1;
  $("back").onclick = () => load(all[here - 1]);
  $("next").onclick = () => load(all[here + 1]);
}

/** Draw the chart with its news lane and the chosen story below it. */
function drawNews(fresh = false) {
  const { x, lane } = drawChart($("chart"), data, picked, fresh);
  const dot = (time, name, press, title) => {
    const one = make("button", "", name);
    one.style.left = `${x(+new Date(time))}px`;
    one.style.top = `${lane}px`;
    one.setAttribute("aria-label", title);
    one.onmouseenter = one.onfocus = () => { $("tip").textContent = title; $("tip").hidden = false; $("tip").style.left = `clamp(${$("tip").offsetWidth / 2}px, ${x(+new Date(time))}px, 100% - ${$("tip").offsetWidth / 2 + 10}px)`; };
    one.onmouseleave = one.onblur = () => { $("tip").hidden = true; };
    if (press) { one.onclick = press; one.setAttribute("aria-pressed", name === "on"); }
    return one;
  };
  const groups = new Map();
  (data.events || []).forEach(one => groups.set(one.time, [...groups.get(one.time) || [], one.title]));
  $("tip").hidden = true;
  $("lane").replaceChildren(
    ...top5.map(story => dot(story.time, story === picked ? "on" : "", () => { picked = story; drawNews(); }, story.title.length > 70 ? `${story.title.slice(0, 68)}\u2026` : story.title)),
    ...[...groups].map(([time, titles]) => dot(time, "event", null, `${clock(time)} ${titles.join(", ")}`)),
  );
  $("news").querySelectorAll("button").forEach(button => { button.disabled = top5.length < 2; });
  if (!picked) { $("story").replaceChildren(make("span", "No market news yet")); $("move").textContent = ""; return; }
  const link = make("a", picked.title);
  if (/^https?:/.test(picked.url)) Object.assign(link, { href: picked.url, target: "_blank", rel: "noopener noreferrer" });
  const sound = picked.tone > 0.1 ? "sounds good" : picked.tone < -0.1 ? "sounds bad" : "neutral";
  $("story").replaceChildren(link, make("span", `${picked.source}, ${moment(picked.time)}, ${sound}${picked.told > 1 ? `, told ${picked.told} times` : ""}`));
  $("move").replaceChildren(...(picked.move === null ? [] : [make("b", signed(picked.move)), document.createTextNode("30 min later")]));
}

/** Fill the window with the long tests. */
function drawProof() {
  const old = past.tests["2010 to 2020, year by year"], year = past.tests["June to December 2026, price only"], share = one => `${(100 * one).toFixed(0)}%`;
  const row = (name, pick) => `<tr><td>${name}</td><td>${pick(old["price and news"])}</td><td>${pick(year)}</td></tr>`;
  $("tests").innerHTML = `<p>The range held about as often as it should. The direction is a fair guess, mostly because the market already moved overnight.</p>
    <table><tr><th></th><th>2010 to 2020</th><th>June to Dec 2026</th></tr>
      ${row("Sessions", one => one.sessions)}${row("Closed inside the 8 of 10 range", one => share(one["closes in the 8 of 10 range"]))}
      ${row("Direction right", one => share(one.right))}${row("Always saying up", one => share(one["always up right"]))}</table>
    <p>All sessions were tested with a rule learned from earlier years. The last ${past.sessions.length} sessions were harder: ${$("hits").textContent.replace(" in range", "")} closes landed inside. News explains moves but hardly improves the forecast: with it, the direction was right ${share(old["price and news"].right)} of the time, without it ${share(old["price only"].right)}.</p>
    <p>You could not have earned this. The overnight move is already in the price when the market opens.</p>`;
}

/** Open one session. */
async function load(day) {
  const me = ++asked, answer = await (await fetch(`/api/session?day=${day}`)).json();
  if (me !== asked) return;
  const same = data?.day === day, title = picked?.title;
  data = answer;
  top5 = [];
  const span = new Date(data.at) - new Date(data.start), apart = $("plot").clientWidth < 500 ? 0.12 : 0.05;
  for (const story of data.stories) {
    if (top5.length < 5 && top5.every(one => Math.abs(new Date(one.time) - new Date(story.time)) > apart * span)) top5.push(story);
  }
  const first = top5[0];
  top5.sort((a, b) => a.time.localeCompare(b.time));
  picked = same && top5.find(story => story.title === title) || first || null;
  draw(!same);
}

const turn = step => { picked = top5[(top5.indexOf(picked) + step + top5.length) % top5.length]; drawNews(); };
$("earlier").onclick = () => turn(-1);
$("later").onclick = () => turn(1);
$("live").onclick = () => load(past.coming);
$("more").onclick = () => { drawProof(); $("proof").showModal(); };
$("close").onclick = () => $("proof").close();
addEventListener("resize", () => data && draw());

(async () => {
  past = await (await fetch("/api/record")).json();
  await load(past.coming);
  setInterval(async () => {
    if (document.hidden || data.day !== past.coming) return;
    const shown = past.coming;
    past = await (await fetch("/api/record")).json();
    load(past.coming === shown ? shown : past.coming);
  }, 60000);
})();
