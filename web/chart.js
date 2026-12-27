/* The chart is a grid of blocks. All moves are in percent since the last close. */

const TOP = 36,
  FOOT = 36;

/** Interpolate y at x between sorted points. */
function between(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  const i = xs.findIndex(one => one >= x);
  return i < 0 ? ys.at(-1) : ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]);
}

/** Measure the grid: night, forecast, the 50 possible closes and the numbers beside them. */
function measure(svg, data) {
  const width = Math.max(300, svg.clientWidth),
    height = Math.max(200, svg.clientHeight),
    small = width < 600,
    cell = small ? 6 : width < 1200 ? 8 : 10;
  const start = +new Date(data.start),
    at = +new Date(data.at),
    end = +new Date(data.closing);
  const price = data.price.map(([time, move]) => [+new Date(time), move]),
    known = price.concat([[at, data.gap]]).sort((a, b) => a[0] - b[0]);
  const all = [0, ...known.map(one => one[1]), ...(small ? data.edges : data.closes.slice(1, -1)), data.result ?? 0];
  const rows = Math.floor((height - TOP - FOOT) / cell),
    low = Math.min(...all),
    step = (Math.max(...all) - low) / (rows - 1);
  const row = move => Math.max(0, Math.min(rows - 1, Math.round((move - low) / step))),
    top = index => TOP + (rows - 1 - index) * cell;
  const stacks = new Map();
  data.closes.forEach(move => stacks.set(row(move), [...(stacks.get(row(move)) || []), move]));
  const label = small ? 104 : 200,
    pile = small ? 0 : Math.max(...[...stacks.values()].map(one => one.length)) * cell;
  const columns = Math.floor((width - label - pile - 2 * cell) / cell),
    night = Math.round(columns * 0.56),
    ahead = columns - night;
  const time = column =>
    column < night ? start + ((at - start) * column) / (night - 1) : at + ((end - at) * (column - night + 1)) / ahead;
  const column = when =>
    when <= at
      ? Math.round(((when - start) / (at - start)) * (night - 1))
      : Math.min(columns - 1, night - 1 + Math.round(((when - at) / (end - at)) * ahead));
  return {
    width,
    height,
    small,
    cell,
    rows,
    low,
    step,
    row,
    top,
    stacks,
    columns,
    night,
    time,
    column,
    known,
    at,
    end,
    label,
    pile: (columns + 1) * cell,
  };
}

/** Give the move below which a part of all possible prices lies. Share says how much of the time until the close is over. */
function limit(data, share, part) {
  const spread = between([...data.spreads.keys()], data.spreads, share * (data.spreads.length - 1));
  return data.gap + data.shift * share + spread * between(data.levels, data.shape, part);
}

/** Rows that the price touched in one column. */
function touched(m, column) {
  const from = m.time(column - 1),
    to = m.time(column),
    inside = m.known.filter(([time]) => time > from && time <= to).map(one => one[1]);
  const latest = m.known.findLast(([time]) => time <= from),
    next = m.known.find(([time]) => time >= to);
  if (!next) return null;
  const edge = when => {
    const a = m.known.findLast(([time]) => time <= when) || m.known[0],
      b = m.known.find(([time]) => time >= when);
    return a[0] === b[0] ? a[1] : a[1] + ((b[1] - a[1]) * (when - a[0])) / (b[0] - a[0]);
  };
  const moves = [...inside, ...(latest ? [edge(from)] : []), edge(to)].map(m.row);
  return [Math.min(...moves), Math.max(...moves)];
}

const words = (left, y, text, more = "") => `<text x="${left}" y="${y}" ${more}>${text}</text>`;
const price = (data, move) => Math.round(data.close * (1 + move / 100)).toLocaleString("en");

/** Write the numbers beside the chart, at their height in it. They move apart when they would touch. */
function drawNumbers(m, data, right) {
  const done = data.result !== null,
    value = move => price(data, move);
  const rise = Math.round(100 * data.chance),
    big = m.small ? 24 : 40,
    note = 18,
    number = done ? note : big;
  const marks = [
    { move: data.edges[4], text: value(data.edges[4]), size: number, over: ["Likely close"] },
    {
      move: 0,
      text: value(0),
      size: note,
      over: done ? [] : [`${rise}% higher`],
      under: done ? [] : [`${100 - rise}% lower`],
    },
    {
      move: data.edges[0],
      text: value(data.edges[0]),
      size: number,
      under: m.small ? ["8 of 10 land", "in between"] : ["8 of 10 land in between"],
    },
    ...(done
      ? [
          {
            move: data.result,
            text: value(data.result),
            size: big,
            name: "strong",
            under: [
              data.edges[0] <= data.result && data.result <= data.edges[4]
                ? "Closed inside"
                : m.small
                  ? "Outside"
                  : "Closed outside",
            ],
          },
        ]
      : []),
  ]
    .sort((a, b) => b.move - a.move)
    .map(({ over = [], under = [], ...mark }) => ({
      ...mark,
      over,
      under,
      y: m.top(m.row(mark.move)) + m.cell / 2 - 1,
      up: mark.size / 2 + over.length * note,
      down: mark.size / 2 + under.length * note,
    }));
  marks.forEach((mark, i) => {
    mark.y = Math.max(mark.y, i ? marks[i - 1].y + marks[i - 1].down + mark.up + 4 : mark.up);
  });
  marks.reverse().forEach((mark, i) => {
    mark.y = Math.min(mark.y, i ? marks[i - 1].y - marks[i - 1].up - mark.down - 4 : m.height - mark.down - 8);
  });
  const beside = mark =>
    mark.over
      .map((line, i) => words(right, mark.y - mark.size / 2 - 5 - (mark.over.length - 1 - i) * note, line))
      .join("") +
    `<text x="${right}" y="${mark.y + mark.size * 0.35}" class="${(done && mark.name !== "strong") || (mark.move === 0 && mark.size === note) ? "" : "strong"}" style="font-size:${mark.size === note ? 15 : mark.size}px">${mark.text}</text>` +
    mark.under.map((line, i) => words(right, mark.y + mark.size / 2 + 13 + i * note, line)).join("");
  return marks.map(beside).join("");
}

/** Find the first place along the line of the last close where a label covers no black blocks. */
function findPlace(m, edge) {
  const base = m.row(0),
    span = Math.ceil(70 / m.cell),
    reach = Math.ceil(22 / m.cell),
    begin = Math.ceil(edge / m.cell);
  const clear = (column, way) =>
    (way > 0 || base > reach) &&
    Array.from({ length: span }, (_, i) => touched(m, column + i)).every(
      rows =>
        !rows || (way > 0 ? rows[1] <= base || rows[0] > base + reach : rows[0] >= base || rows[1] < base - reach),
    );
  const spots = Array.from({ length: Math.max(1, m.night - span - begin) }, (_, i) => [
    [begin + i, 1],
    [begin + i, -1],
  ]).flat();
  const found = spots.find(one => clear(...one));
  return found && { left: found[0] === begin ? edge : found[0] * m.cell, above: found[1] > 0 };
}

/** Draw the night, the forecast and the 50 possible closes. */
function drawChart(svg, data, picked, fresh) {
  const m = measure(svg, data),
    { cell, top } = m,
    done = data.result !== null,
    size = cell - 2;
  const block = (left, index, name, more = "") =>
    `<rect x="${left}" y="${top(index)}" width="${size}" height="${size}" rx="${cell > 6 ? 1.5 : 1}" class="${name}" ${more}/>`;
  let night = "",
    ahead = "",
    real = "";
  for (let column = 0; column < m.columns; column++) {
    const rows = touched(m, column);
    if (rows)
      for (let index = rows[0]; index <= rows[1]; index++) {
        if (column < m.night) night += block(column * cell, index, "", 'fill="#161616"');
        else real += block(column * cell, index, "", 'fill="#161616"');
      }
    if (column < m.night) continue;
    const share = (column - m.night + 1) / (m.columns - m.night),
      edge = part => m.row(limit(data, share, part));
    const within = (index, part) => edge(part) <= index && index <= edge(1 - part);
    for (let index = edge(0.1); index <= edge(0.9); index++)
      ahead += block(column * cell, index, within(index, 0.4) ? "p3" : within(index, 0.25) ? "p2" : "p1");
  }
  let pile = "";
  if (!m.small)
    m.stacks.forEach((moves, index) =>
      moves.forEach((move, i) => {
        pile += block(m.pile + i * cell, index, "", `fill="${move > 0 ? "#5e5c58" : "#b5b2ab"}"`);
      }),
    );
  const end = m.height - FOOT + 8,
    edge = m.small ? 20 : 32,
    first = 12;
  const zero = top(m.row(0)) + size / 2,
    split = m.night * cell - 1,
    open = m.column(+new Date(data.opening)) * cell - 1,
    right = m.width - m.label + (m.small ? 12 : 24);
  const found = findPlace(m, edge),
    spot = picked ? m.column(+new Date(picked.time)) * cell + size / 2 : null;
  svg.innerHTML = `
    ${spot === null ? "" : `<rect x="${spot - 1.5}" y="${first}" width="3" height="${end - first}" class="p3"/>`}
    <g class="${fresh ? "ahead" : ""}">${ahead}${real}${pile}</g><g class="${fresh ? "night" : ""}">${night}</g>
    <line x1="0" x2="${right - 12}" y1="${zero}" y2="${zero}" stroke="#161616" stroke-dasharray="1 5" stroke-width="1.6" stroke-linecap="round"/>
    <line x1="${split}" x2="${split}" y1="${first}" y2="${end}" stroke="#161616" stroke-width="1.5"/>
    ${words(split - 8, first + 9, done || m.at >= +new Date(data.opening) - 18e5 ? "Forecast made" : `Now ${price(data, data.gap)}`, 'text-anchor="end"')}
    ${open - split > 12 ? `<line x1="${open}" x2="${open}" y1="${first}" y2="${end}" stroke="#8b8984"/>` : ""}
    ${open + 68 < right || !m.small ? words(open + 8, first + 9, "Opening") : ""}
    ${done ? `<rect x="${(m.columns - 1) * cell - 3}" y="${top(m.row(data.result)) - 3}" width="${size + 6}" height="${size + 6}" rx="3" fill="#161616" stroke="#f4f3f0" stroke-width="2"/>` : ""}
    ${found ? words(found.left, zero + (found.above ? -10 : 20), "Last close") : ""}
    ${drawNumbers(m, data, right)}
    ${words(edge, m.height - 8, moment(data.start))}${words(m.columns * cell, m.height - 8, `Close, ${moment(data.closing)}`, 'text-anchor="end"')}`;
  svg.setAttribute(
    "aria-label",
    `Nasdaq 100 since the last close at ${price(data, 0)}. Likely close ${price(data, data.edges[0])} to ${price(data, data.edges[4])}. ${Math.round(100 * data.chance)} of 100 possible closes are higher.${done ? ` It closed at ${price(data, data.result)}.` : ""}`,
  );
  return m;
}

/** Draw a small line for another market. */
function spark(values) {
  const low = Math.min(...values),
    high = Math.max(...values),
    y = value => 18 - (16 * (value - low)) / (high - low || 1);
  const points = values
    .map((value, i) => `${((100 * i) / (values.length - 1)).toFixed(1)} ${y(value).toFixed(1)}`)
    .join("L");
  return `<svg viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true"><path d="M${points}" fill="none" stroke="#161616" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}

/** Draw one past range with the real close as a black block. */
function bar(row, most) {
  const x = move => 50 + (50 * move) / most,
    span = (a, b, name) => `<i class="${name}" style="left:${x(a)}%;width:${x(b) - x(a)}%"></i>`;
  return `<span class="bar">${span(row.edges[0], row.edges[4], "p1")}${span(row.edges[1], row.edges[3], "p2")}<i class="real ${inside(row) ? "" : "missed"}" style="left:${x(row.change)}%"></i></span>`;
}
