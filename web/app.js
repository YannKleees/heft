const $ = id => document.getElementById(id);
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const CLEAR = 0.1;  // tones closer to 0 stay on the floor
const lifted = new Set(), ideas = [];
let follow = JSON.parse(localStorage.getItem("follow")) || ["Nvidia", "Apple", "Fed", "China"];
let past = null, data = null, shown = 0, picked = null, newest = null, playing = 0;

/* Words */

const make = (tag, text = "", name = "") => Object.assign(document.createElement(tag), { textContent: text, className: name });
const points = value => Math.abs(value).toFixed(Math.abs(value) < 9.95 ? 1 : 0);
const date = iso => new Date(`${iso}T12:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
const clock = time => new Date(time).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" });
const named = term => new RegExp(`\\b${term.replace(/\W/g, "\\$&")}\\b`, term === term.toUpperCase() ? "" : "i");
const followed = story => follow.some(term => story.titles.some(title => named(term).test(title)));
const plural = (count, one, many) => `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

/* The scale: everything on the page follows from this function */

/** Weigh the first headlines of the session, without the stories that were lifted off. */
function weigh(count, without = lifted) {
  const stories = new Map();
  for (const row of data.headlines.slice(0, count)) {
    const story = stories.get(row.story) || { id: row.story, first: row, titles: [], outlets: new Set(), tones: [], words: new Set() };
    story.titles.push(row.title);
    story.outlets.add(row.source);
    story.tones.push(row.tone);
    row.words.forEach(word => story.words.add(word));
    stories.set(row.story, story);
  }
  ideas.forEach((idea, i) => stories.set(`idea${i}`, { id: `idea${i}`, idea: true, first: idea, titles: [idea.title], outlets: new Set(["You"]), tones: [idea.tone], words: new Set(idea.words) }));
  const all = [...stories.values()], on = all.filter(story => !without.has(story.id));
  const { base, slope } = data.rule, enough = on.length >= 3;
  for (const story of all) {
    story.tone = story.tones.reduce((sum, tone) => sum + tone, 0) / story.tones.length;
    story.weight = enough ? 100 * slope * story.tone / on.length : 0;
  }
  const side = sign => on.reduce((sum, story) => sum + Math.max(0, sign * story.weight), 0);
  const up = side(1), down = side(-1);
  return { all, on, up, down, chance: Math.min(95, Math.max(5, 100 * base + up - down)) };
}

/** Swing the beam like a real balance. */
const beam = { angle: 0, speed: 0, goal: 0, moving: false };
function swing() {
  beam.speed = (beam.speed + (beam.goal - beam.angle) * 0.045) * 0.88;
  beam.angle += beam.speed;
  if (calm || Math.abs(beam.speed) + Math.abs(beam.goal - beam.angle) < 0.01) Object.assign(beam, { angle: beam.goal, speed: 0, moving: false });
  const drop = Math.sin(beam.angle * Math.PI / 180) * $("arm").offsetWidth / 2;
  $("arm").style.setProperty("--turn", `${beam.angle}deg`);
  $("trayUp").style.setProperty("--drop", `${-drop}px`);
  $("trayDown").style.setProperty("--drop", `${drop}px`);
  if (beam.moving) requestAnimationFrame(swing);
}

/** Stack stories, the heaviest at the bottom. A slab is as high as its weight. */
function stack(host, stories, scale) {
  const old = new Map([...host.children].map(slab => [slab.dataset.id, slab]));
  stories.sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).forEach((story, i) => {
    const id = `${data.day} ${story.id}`, known = old.get(id), slab = known || make("button");
    old.delete(id);
    if (!known) {
      slab.dataset.id = id;
      slab.append(make("b"), make("span", story.first.title));
      slab.onclick = () => { picked = picked === story.id ? null : story.id; playing++; draw(); };
    }
    const height = Math.abs(story.weight) * scale - 2;
    slab.firstChild.textContent = points(story.weight);
    slab.title = story.first.title;
    slab.setAttribute("aria-label", `${story.first.title}, ${points(story.weight)} points`);
    slab.style.height = `${Math.max(2, height)}px`;
    slab.className = ["slab", height < 14 && "tiny", followed(story) && "followed", story.id === newest && "new", story.idea && "idea", story.id === picked && "picked"].filter(Boolean).join(" ");
    if (host.children[i] !== slab) host.insertBefore(slab, host.children[i] || null);
    if (!known && !calm && story.id === newest) slab.animate([{ transform: "translateY(-420px)" }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(.5,0,1,.7)" });
  });
  old.forEach(slab => slab.remove());
}

/* Drawing */

/** Redraw the page for the headlines shown so far. */
function draw() {
  const now = weigh(shown), clear = now.on.filter(story => Math.abs(story.tone) >= CLEAR);
  const scale = Math.min(46, ($("stage").clientHeight - 236) / Math.max(1, now.up, now.down));
  stack($("up"), clear.filter(story => story.tone > 0), scale);
  stack($("down"), clear.filter(story => story.tone < 0), scale);
  stack($("even"), now.on.filter(story => Math.abs(story.tone) < CLEAR), scale);
  beam.goal = -9 * Math.tanh((now.up - now.down) / 7);
  if (!beam.moving) { beam.moving = true; swing(); }
  $("ups").textContent = points(now.up);
  $("downs").textContent = points(now.down);

  const chance = Math.round(now.chance), usual = 100 * data.rule.base, last = past.sessions.find(row => row.day === data.day);
  $("chance").textContent = `${chance}%`;
  $("session").textContent = date(data.day);
  $("meaning").textContent = "chance that the Nasdaq rises";
  $("sum").replaceChildren(...[["On a usual day", `${usual.toFixed(0)}%`], ["News adds", points(now.up)], ["News takes", points(now.down)], ...(last && shown === data.headlines.length ? [["It really", `${last.change > 0 ? "rose" : "fell"} ${Math.abs(last.change)}%`]] : [])].map(([name, value]) => {
    const row = make("div"); row.append(make("dt", name), make("dd", value)); return row;
  }));
  const lean = now.up - now.down;
  $("title").textContent = Math.abs(lean) < 1 ? "The news is balanced" : `The news leans ${lean > 0 ? "up" : "down"}`;
  const locks = new Date(data.end) > new Date() ? `Forecast locks ${clock(data.end)}` : "Locked before the opening bell";
  $("count").textContent = lifted.size ? `${plural(lifted.size, "story", "stories")} lifted off. With everything on: ${Math.round(weigh(shown, new Set()).chance)}%` : `${plural(shown, "headline", "headlines")}, ${plural(now.all.filter(story => !story.idea).length, "real story", "real stories")}. ${locks}`;
  drawStory(now);
  drawWatch(now);
  drawPen();
}

/** Explain the chosen story, or the newest one. */
function drawStory(now) {
  const story = now.all.find(one => one.id === (picked ?? newest)) || now.on.toSorted((a, b) => Math.abs(b.weight) - Math.abs(a.weight))[0];
  const box = $("story");
  box.replaceChildren();
  if (!story) return box.append(make("h3", "No market news yet"));
  const { first } = story, off = lifted.has(story.id);
  box.append(make("h3", picked !== null ? "You picked" : newest !== null ? "Just in" : "Heaviest story"), make("h4", first.title));
  const source = make("p", story.idea ? "Your own headline" : `${first.source}, ${clock(first.time)}. `, "soft");
  if (/^https?:/.test(first.url)) source.append(Object.assign(make("a", "Read"), { href: first.url, target: "_blank", rel: "noopener noreferrer" }));
  const facts = make("dl");
  const without = Math.round(weigh(shown, new Set([...lifted, story.id])).chance);
  [
    ["Sounds", story.tone >= 0.5 ? "very good" : story.tone >= CLEAR ? "good" : story.tone > -CLEAR ? "neutral" : story.tone > -0.5 ? "bad" : "very bad"],
    ...(story.words.size ? [["Because of", [...story.words].slice(0, 3).join(", ")]] : []),
    ["Told", story.titles.length > 1 ? `${story.titles.length} times, counted once` : "once"],
    ["Moves the forecast", off ? "lifted off" : `${points(story.weight)} ${story.weight < 0 ? "down" : "up"}`],
    ...(off ? [] : [["Without it", `${without}%`]]),
  ].forEach(([name, value]) => { const row = make("div"); row.append(make("dt", name), make("dd", value)); facts.append(row); });
  const lift = make("button", off ? "Put it back" : "Lift it off", "dark");
  lift.onclick = () => {
    playing++;
    picked = story.id;
    if (story.idea) { ideas.splice(+story.id.slice(4), 1); picked = null; $("answer").textContent = ""; }
    else if (!lifted.delete(story.id)) lifted.add(story.id);
    draw();
    $("story").querySelector("button")?.focus();
  };
  box.append(source, facts, lift);
}

/** Show how much each followed name weighs. */
function drawWatch(now) {
  localStorage.setItem("follow", JSON.stringify(follow));
  $("watch").replaceChildren(...follow.map(term => {
    const mine = now.on.filter(story => named(term).test(story.titles.join(" ")));
    const sum = mine.reduce((total, story) => total + story.weight, 0), row = make("li", term);
    const drop = Object.assign(make("button", "\u00d7"), { onclick: () => { follow = follow.filter(one => one !== term); draw(); } });
    drop.setAttribute("aria-label", `Stop following ${term}`);
    row.append(make("span", !mine.length ? "no news" : Math.abs(sum) < 0.05 ? `${mine.length}, no effect` : `${mine.length}, ${points(sum)} ${sum < 0 ? "down" : "up"}`), drop);
    return row;
  }));
}

/** Write the forecast as one pen line. The heaviest stories become loops. */
function drawPen() {
  const { width, height } = $("plot").getBoundingClientRect(), start = +new Date(data.start), end = +new Date(data.end);
  const x = time => 40 + (width - 48) * (time - start) / (end - start);
  const steps = data.headlines.map((row, i) => ({ row, time: +new Date(row.time), chance: weigh(i + 1, new Set()).chance }));
  const range = Math.max(8, ...steps.map(step => Math.abs(step.chance - 100 * data.rule.base))) + 3;
  const y = chance => (height - 24) / 2 - (chance - 100 * data.rule.base) / range * (height - 56) / 2 + 2;
  const final = weigh(data.headlines.length, new Set()).all.filter(story => !story.idea).toSorted((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).slice(0, 7);
  const heavy = new Map(final.map((story, i) => [story.first, { story, radius: 11 - i }]));
  const line = [[x(start), y(100 * data.rule.base)]];
  let fills = "";
  steps.slice(0, shown).forEach(({ row, time, chance }) => {
    line.push([x(time), y(chance)]);
    if (heavy.has(row)) {
      const { story, radius } = heavy.get(row), ring = loop(x(time), y(chance), story.weight > 0, radius);
      line.push(...ring);
      fills += `<path d="M${ring.slice(6, 35).map(point => point.map(v => v.toFixed(1)).join(" ")).join("L")}Z" fill="${followed(story) ? "#f6b7dd" : "#ebeaec"}"/>`;
    }
  });
  const here = shown < data.headlines.length ? steps[shown - 1]?.time ?? start : Math.min(end, Math.max(Date.now(), start));
  line.push([Math.max(x(here), line.at(-1)[0]), line.at(-1)[1]]);
  const middle = y(100 * data.rule.base), label = (at, text, anchor) => `<text x="${at}" y="${height - 2}" text-anchor="${anchor}">${text}</text>`;
  $("pen").innerHTML = `<line x1="40" x2="${width}" y1="${middle}" y2="${middle}" stroke="#c9c6ce" stroke-dasharray="2 6"/><text x="0" y="${middle + 4}">${(100 * data.rule.base).toFixed(0)}%</text>`
    + fills + `<path d="${stroke(line, 2.6)}" fill="#161616"/><circle cx="${line.at(-1)[0]}" cy="${line.at(-1)[1]}" r="5" fill="#a3176f"/>`
    + label(40, `Close, ${clock(start)}`, "start") + label(width - 4, `Opening, ${clock(end)}`, "end");
  $("scrub").value = 1000 * (here - start) / (end - start);
  $("scrub").setAttribute("aria-valuetext", clock(here));
}

/** Show the results of all past forecasts. */
function drawRecord() {
  const right = past.sessions.filter(row => (row.chance > 0.5) === (row.change > 0)).length;
  $("hits").textContent = `${right} of ${past.sessions.length} right`;
  $("versus").textContent = `Always saying up: ${past.sessions.filter(row => row.change > 0).length}`;
  const most = Math.max(...past.sessions.map(row => Math.abs(row.change)));
  $("bars").replaceChildren(...[...past.sessions, { day: past.coming, chance: 0, change: 0 }].map(row => {
    const bar = make("button"), size = 3 + 32 * Math.abs(row.change) / most, open = row.day === past.coming;
    bar.style.setProperty("--size", size);
    bar.style.setProperty("--low", row.change < 0 ? -size : 0);
    if (!open && (row.chance > 0.5) === (row.change > 0)) bar.className = "right-call";
    bar.title = open ? `${date(row.day)}, still open` : `${date(row.day)}: said ${Math.round(100 * row.chance)}%, ${row.change > 0 ? "rose" : "fell"} ${Math.abs(row.change)}%`;
    bar.setAttribute("aria-label", bar.title);
    bar.setAttribute("aria-current", row.day === data.day);
    bar.onclick = () => { load(row.day); scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" }); };
    return bar;
  }));
}

/** Fill the window with the long test. */
function drawProof() {
  const [old, now] = Object.values(past.tests), says = old["rose when Heft said"];
  const cell = share => `${(100 * share).toFixed(0)} of 100`;
  $("tests").innerHTML = `<p>A little better than guessing, and only before the opening bell. Heft reads the overnight news, stops at 9:00 in New York and never sees the session it predicts.</p>
    <table><tr><th>When Heft said</th><th>Sessions</th><th>The Nasdaq rose</th></tr>${Object.entries(says).map(([name, row]) => `<tr><td>${name}%</td><td>${row.size}</td><td>${cell(row.mean)}</td></tr>`).join("")}</table>
    <p>These are ${old.sessions} sessions from 2010 to 2020, always tested on years it had not learned from. Overall it was right ${cell(old.right)} times, always saying up ${cell(old["always up right"])}. This season it was right ${cell(now.right)} times in ${now.sessions} sessions, too few to be sure.</p>
    <p>Much of the move is often already in the price at the opening, so this is no way to make money.</p>`;
}

/* Actions */

/** Show the headlines one after another, the whole session in a few seconds. */
async function replay() {
  const me = ++playing, pause = Math.max(25, Math.min(400, 9000 / data.headlines.length));
  picked = newest = null;
  lifted.clear();
  for (shown = 0; shown < data.headlines.length;) {
    shown++;
    newest = data.headlines[shown - 1].story;
    draw();
    await new Promise(done => setTimeout(done, pause));
    if (me !== playing) return;
  }
  newest = null;
  draw();
}

/** Open one session. */
async function load(day) {
  const me = ++playing, answer = await (await fetch(`/api/session?day=${day}`)).json();
  if (me !== playing) return;
  data = answer;
  lifted.clear();
  ideas.length = 0;
  picked = newest = null;
  $("answer").textContent = "";
  $("replay").hidden = false;
  drawRecord();
  if (calm) { shown = data.headlines.length; draw(); } else replay();
}

/** Count in stories that came out since the last look. */
async function update() {
  if (data?.day !== past.coming || shown < data.headlines.length || document.hidden) return;
  const fresh = await (await fetch(`/api/session?day=${data.day}`)).json();
  const known = data.headlines.length, me = playing;
  data = fresh;
  while (shown < data.headlines.length && me === playing) {
    newest = data.headlines[shown++].story;
    draw();
    await new Promise(done => setTimeout(done, 1500));
  }
  if (known === data.headlines.length) drawPen();
}

$("replay").onclick = replay;
$("scrub").oninput = event => {
  playing++;
  const time = +new Date(data.start) + event.target.value / 1000 * (new Date(data.end) - new Date(data.start));
  shown = data.headlines.filter(row => +new Date(row.time) <= time).length;
  newest = picked = null;
  draw();
};
$("follow").onsubmit = event => {
  event.preventDefault();
  const term = $("term").value.trim();
  if (term.length > 1 && !follow.includes(term)) follow = [...follow, term].slice(-5);
  $("term").value = "";
  draw();
};
$("try").onsubmit = async event => {
  event.preventDefault();
  const title = $("idea").value.trim() || $("idea").placeholder;
  if (title.length < 5) return;
  playing++;
  shown = data.headlines.length;
  const before = Math.round(weigh(shown).chance);
  const reply = await fetch("/api/weigh", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) });
  ideas.push({ title, ...await reply.json() });
  picked = null;
  newest = `idea${ideas.length - 1}`;
  draw();
  $("answer").textContent = `From ${before}% to ${Math.round(weigh(shown).chance)}%`;
  $("idea").value = "";
};
$("more").onclick = () => { drawProof(); $("proof").showModal(); };
$("close").onclick = () => $("proof").close();
addEventListener("resize", () => data && draw());

(async () => {
  past = await (await fetch("/api/record")).json();
  await load(past.coming);
  setInterval(update, 60000);
})();
