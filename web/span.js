/* Longer and shorter times than one day: 1W, 1M, pinch, wheel and drag. A session is one unit wide, nights and weekends included. */

let span = null,
  joined = null,
  scale = null;

/** Load all sessions of the stock once and join their prices. */
async function join() {
  const asset = past.asset,
    days = [...past.sessions.map(row => row.day), past.coming];
  if (joined?.asset === asset && joined.days.length === days.length) return joined;
  const all = await Promise.all(days.map(day => source.session(asset, day))),
    points = all.flatMap((one, i) => {
      const from = +new Date(one.start),
        to = +new Date(one.closing);
      return one.price.map(([time, move]) => [
        i + Math.min(1, (new Date(time) - from) / (to - from)),
        one.close * (1 + move / 100),
        +new Date(time),
      ]);
    });
  if (past.asset === asset) joined = { asset, days, at: points.map(one => one[0]), price: points.map(one => one[1]), time: points.map(one => one[2]), last: all.at(-1) };
  return joined;
}

/** Add the live price at the end. A window that ends now moves along. */
function extend() {
  const move = live?.moves[data.name];
  if (move === undefined || joined?.asset !== data.asset || joined.last.result !== null) return;
  const { start, closing, close } = joined.last,
    from = +new Date(start),
    one = joined.days.length - 1 + Math.min(1, (new Date(live.time) - from) / (new Date(closing) - from)),
    end = joined.at.at(-1);
  if (one <= end) return;
  joined.at.push(one);
  joined.price.push(close * (1 + move / 100));
  joined.time.push(+new Date(live.time));
  if (span && span.to >= end - 0.001) clamp(span.from + one - end, one);
}

/** Keep the window inside the known prices. */
function clamp(from, to) {
  const end = joined.at.at(-1),
    width = Math.min(end, Math.max(0.08, to - from)),
    right = Math.min(end, Math.max(width, to));
  span = { from: right - width, to: right };
}

/** Show the last sessions, or one day again. */
async function range(count) {
  if (playing) stop();
  if (!count) {
    span = null;
    return data.day === past.coming ? paint() : load(data.asset);
  }
  await ask(join, () => true);
  clamp(joined.at.at(-1) - count, joined.at.at(-1));
  tall = 0;
  paint();
}

/** Zoom around a place in the chart. Factors above 1 show more time. */
function zoom(factor, share = 1) {
  if (joined?.asset !== data.asset) return join();
  if (!span) {
    const i = joined.days.indexOf(data.day);
    clamp(i, i + 1);
  }
  const width = span.to - span.from,
    middle = span.from + share * width;
  clamp(middle - share * width * factor, middle + (1 - share) * width * factor);
  paint();
}

/** Move the window by a share of its width. */
function pan(share) {
  const width = span.to - span.from;
  clamp(span.from + share * width, span.to + share * width);
  paint();
}

/** Draw the window and say what happened in it. */
function drawSpan() {
  const svg = $("chart"),
    width = Math.max(300, svg.clientWidth),
    height = Math.max(200, svg.clientHeight),
    small = width < 600,
    cell = small ? 6 : width < 1200 ? 8 : 10,
    columns = Math.floor((width - (small ? 68 : 92)) / cell),
    { at, price: prices, time, days } = joined,
    value = u => between(at, prices, u),
    u = column => span.from + ((span.to - span.from) * column) / columns;
  const lines = Array.from({ length: columns }, (_, column) => {
    const inside = at.flatMap((one, i) => (one >= u(column) && one <= u(column + 1) ? [prices[i]] : []));
    return [value(u(column)), value(u(column + 1)), ...inside];
  });
  const low = Math.min(...lines.flat()),
    high = Math.max(...lines.flat()),
    rows = Math.floor((height - TOP - FOOT) / cell),
    row = one => Math.round(((one - low) / (high - low || 1)) * (rows - 1)),
    y = one => TOP + (1 - (one - low) / (high - low || 1)) * (rows - 1) * cell + cell / 2 - 1,
    right = columns * cell,
    digits = prices.at(-1) < 1000 ? 2 : 0,
    write = one => one.toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits }),
    [first, last] = [value(span.from), value(span.to)],
    change = 100 * (last / first - 1);
  let picture = "";
  if (settings.chart === "blocks")
    lines.forEach((line, column) => {
      for (let i = row(Math.min(...line)); i <= row(Math.max(...line)); i++)
        picture += `<rect x="${column * cell}" y="${TOP + (rows - 1 - i) * cell}" width="${cell - 2}" height="${cell - 2}" rx="1" class="ink"/>`;
    });
  else {
    const seen = at.flatMap((one, i) => (one >= span.from && one <= span.to ? [[one, prices[i]]] : [])),
      pixels = [[span.from, first], ...seen, [span.to, last]].map(
        ([one, price]) => [((one - span.from) / (span.to - span.from)) * columns * cell, price],
      );
    picture =
      settings.chart === "candles"
        ? drawCandles(pixels, y)
        : `<path d="M${pixels.map(([x, price]) => `${x.toFixed(1)} ${y(price).toFixed(1)}`).join("L")}" class="price"/>`;
  }
  const when = one => between(at, time, one),
    count = small ? 3 : 6,
    label = one =>
      span.to - span.from > 2 ? short(days[Math.min(days.length - 1, Math.floor(one))]).replace(/^\w+ /, "") : moment(when(one)),
    marks = Array.from({ length: count }, (_, i) => {
      const x = (right * (i + 0.12)) / count;
      return `<line x1="${x}" x2="${x}" y1="0" y2="${height - FOOT + 8}" class="grid"/>${words(x + 5, height - 8, label(span.from + ((span.to - span.from) * x) / right))}`;
    }),
    axis = drawAxis(right, y, low, high, write, [{ price: last, name: change < 0 ? "fell" : "rose" }]);
  svg.innerHTML = `${axis.lines}${marks.join("")}<g>${picture}</g>
    <line x1="0" x2="${right}" y1="${y(first)}" y2="${y(first)}" class="zero"/>${axis.tags}`;
  svg.setAttribute("aria-label", `${data.name}, ${signed(change)} from ${moment(when(span.from))} to ${moment(when(span.to))}`);
  $("own").hidden = $("top-story").hidden = true;
  scale = { wide: columns * cell, when, value, write, first };

  drawNow(write(last), change, last - first, "");
  const now = span.to >= at.at(-1) - 0.001;
  say("verdict", `${called()} ${now ? "is" : "was"} ${Math.abs(change) < 0.05 ? "unchanged" : `${change < 0 ? "down" : "up"} ${Math.abs(change).toFixed(1)}%`}.`);
  say("worth", ` became ${money(amount * (1 + change / 100))} since ${span.to - span.from > 2 ? short(days[Math.floor(span.from)]) : moment(when(span.from))}.`);
}

/** Mark the button that fits the window. */
function drawSpans() {
  const wide = span && span.to - span.from,
    end = span && joined && span.to >= joined.at.at(-1) - 0.001;
  document.querySelectorAll("#spans [value]").forEach(one => {
    one.ariaPressed = span ? end && Math.abs(wide - one.value) < 0.01 : one.value === "0";
  });
}

/** Read the price under the finger or pointer. */
function scrub(x, y) {
  const area = $("plot").getBoundingClientRect(),
    share = Math.min(1, Math.max(0, (x - area.left) / scale.wide)),
    one = span.from + share * (span.to - span.from),
    value = scale.value(one),
    box = $("tip");
  box.replaceChildren(document.createTextNode(`${short(new Date(scale.when(one)).toISOString().slice(0, 10))}, ${clock(scale.when(one))}`), make("b", `${scale.write(value)}  ${signed(100 * (value / scale.first - 1))}`));
  box.hidden = $("cross").hidden = false;
  $("cross").style.left = `${share * scale.wide - 1}px`;
  box.style.left = `${share > 0.5 ? share * scale.wide - box.offsetWidth - 16 : share * scale.wide + 16}px`;
  box.style.top = `${Math.max(8, Math.min(y - area.top - box.offsetHeight - 24, area.height - box.offsetHeight - 8))}px`;
}

const fingers = new Map();
let gap = null,
  tapped = 0;

/** Distance between two fingers and their middle, as a share of the chart. */
function pinch() {
  const [a, b] = [...fingers.values()],
    area = $("plot").getBoundingClientRect(),
    wide = scale?.wide ?? area.width * 0.75;
  return { size: Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)), middle: Math.min(1, Math.max(0, ((a.x + b.x) / 2 - area.left) / wide)) };
}

$("plot").onpointerdown = event => {
  if (!data || playing) return;
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  $("plot").setPointerCapture(event.pointerId);
  if (fingers.size === 2) {
    $("plot").onpointerleave();
    gap = pinch();
  } else {
    if (span && Date.now() - tapped < 300) range(0);
    tapped = Date.now();
    move(event);
  }
};
$("plot").onpointermove = event => {
  if (!data || playing) return;
  const before = fingers.get(event.pointerId);
  if (before) fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (fingers.size === 2) {
    const now = pinch();
    zoom(gap.size / now.size, now.middle);
    if (span) pan(gap.middle - now.middle);
    gap = now;
  } else if (span && before && event.pointerType === "mouse") {
    pan((before.x - event.clientX) / scale.wide);
    scrub(event.clientX, event.clientY);
  }
  else move(event);
};
$("plot").onpointerup = $("plot").onpointercancel = event => {
  fingers.delete(event.pointerId);
  if (event.pointerType !== "mouse") $("plot").onpointerleave();
};
/** Show the values under one finger in the view of a day or in a longer one. */
function move(event) {
  if (span) scrub(event.clientX, event.clientY);
  else point(event);
}
$("plot").addEventListener(
  "wheel",
  event => {
    if (!data || playing) return;
    event.preventDefault();
    const area = $("plot").getBoundingClientRect();
    if (span && Math.abs(event.deltaX) > Math.abs(event.deltaY)) return pan(event.deltaX / scale.wide);
    zoom(Math.exp(event.deltaY / 400), Math.min(1, (event.clientX - area.left) / (scale?.wide ?? area.width)));
  },
  { passive: false },
);
document.querySelectorAll("#spans [value]").forEach(one => {
  one.onclick = () => data && range(+one.value);
});
