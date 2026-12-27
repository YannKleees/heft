/* The chart is a grid of blocks. All moves are in percent since the last close. */

const TOP = 36,
  FOOT = 36;

/** Interpolate y at x between sorted points. */
function between(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  const i = xs.findIndex(one => one >= x);
  return i < 0 ? ys.at(-1) : ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]);
}

/** Usual size of the move between the forecast and a moment. */
function size(data, time) {
  const share = (time - new Date(data.at)) / (new Date(data.closing) - new Date(data.at));
  return between([...data.spreads.keys()], data.spreads, share * (data.spreads.length - 1));
}

/**
 * Make the forecast start at a later moment and price. What is left of the swings is what was not used up until then.
 * A larger overnight move widens the range, a smaller one narrows it.
 */
function rebase(data, time, gap) {
  const end = +new Date(data.closing),
    used = size(data, time) ** 2,
    { weight, month } = data.jump,
    jump = move => Math.log1p(move ** 2 / Math.exp(month)),
    wider = Math.exp(weight * (jump(gap) - jump(data.gap)));
  const spreads = data.spreads.map(
    (_, i, all) => wider * Math.sqrt(Math.max(0, size(data, time + ((end - time) * i) / (all.length - 1)) ** 2 - used)),
  );
  return {
    ...data,
    spreads,
    gap,
    usual: wider * data.usual,
    noise: wider * data.noise,
    at: `${new Date(time).toISOString().slice(0, 19)}Z`,
  };
}

/** The forecast as it was made, or narrowed by the price at a later moment. By then the news is in the price. */
function outlook(data, time = +new Date(data.at), gap = data.gap) {
  const made = +new Date(data.at),
    end = +new Date(data.closing),
    later = time > made,
    known = later ? size(data, time) : 0;
  const limit = (part, when = end) =>
    gap +
    (later ? 0 : (data.shift * (when - made)) / (end - made)) +
    Math.sqrt(Math.max(0, size(data, when) ** 2 - known ** 2) + (later ? data.noise ** 2 : 0)) *
      between(data.levels, data.shape, part);
  const moves = data.levels.map(part => limit(part));
  return { time, gap, limit, low: limit(0.1), high: limit(0.9), chance: 1 - between(moves, data.levels, 0) };
}

/** Measure the grid: the night, the session and the numbers beside them. */
function measure(svg, data, view) {
  const width = Math.max(300, svg.clientWidth),
    height = Math.max(200, svg.clientHeight),
    small = width < 600,
    cell = small ? 6 : width < 1200 ? 8 : 10;
  const start = +new Date(data.start),
    at = +new Date(data.at),
    end = +new Date(data.closing);
  const known = [...data.price, [data.at, data.gap], ...(data.tick ? [data.tick] : [])]
    .map(([time, move]) => [+new Date(time), move])
    .sort((a, b) => a[0] - b[0]);
  const first = outlook(data),
    reach = (first.high - first.low) / 8;
  const all = [
    0,
    ...known.map(one => one[1]),
    first.low - reach,
    first.high + reach,
    view.low,
    view.high,
    ...(data.frame ?? []),
  ];
  const rows = Math.floor((height - TOP - FOOT) / cell),
    low = Math.min(...all),
    step = (Math.max(...all) - low) / (rows - 1);
  const row = move => Math.max(0, Math.min(rows - 1, Math.round((move - low) / step))),
    top = index => TOP + (rows - 1 - index) * cell;
  const exact = move => top((move - low) / step) + cell / 2 - 1;
  const label = small ? 104 : 200,
    columns = Math.floor((width - label) / cell),
    night = Math.round(columns * 0.5),
    ahead = columns - night;
  const time = column =>
    column < night ? start + ((at - start) * column) / (night - 1) : at + ((end - at) * (column - night + 1)) / ahead;
  const column = when =>
    when <= at
      ? Math.round(((when - start) / (at - start)) * (night - 1))
      : Math.min(columns - 1, night - 1 + Math.round(((when - at) / (end - at)) * ahead));
  return { width, height, small, cell, row, top, exact, columns, night, time, column, known, at, label, first };
}

/** Rows that the price touched in one column. */
function touched(m, column) {
  const from = m.time(column - 1),
    to = m.time(column),
    inside = m.known.filter(([time]) => time > from && time <= to).map(one => one[1]);
  const latest = m.known.findLast(([time]) => time <= from),
    next = m.known.find(([time]) => time >= to);
  if (!next && !inside.length) return null;
  const edge = when => {
    const a = m.known.findLast(([time]) => time <= when) || m.known[0],
      b = m.known.find(([time]) => time >= when);
    return a[0] === b[0] ? a[1] : a[1] + ((b[1] - a[1]) * (when - a[0])) / (b[0] - a[0]);
  };
  const moves = [...inside, ...(latest ? [edge(from)] : []), ...(next ? [edge(to)] : [])].map(m.row);
  return [Math.min(...moves), Math.max(...moves)];
}

const words = (left, y, text, more = "") => `<text x="${left}" y="${y}" ${more}>${text}</text>`;
/** Write a price, stocks with cents and the index without. */
function price(data, move) {
  const digits = data.close < 1000 ? 2 : 0;
  return (data.close * (1 + move / 100)).toLocaleString("en", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** Write the numbers beside the chart, at their height in it. They move apart when they would touch. */
function drawNumbers(m, data, view, right) {
  const done = data.result !== null,
    value = move => price(data, move);
  const rise = Math.round(100 * view.chance),
    big = m.small ? 24 : 40,
    note = 18,
    number = done ? note : big,
    worth = move => (done || m.height < 320 ? [] : [gain(move)]);
  const marks = [
    { move: view.high, text: value(view.high), size: number, over: ["Likely close"], under: worth(view.high) },
    {
      move: 0,
      text: value(0),
      size: note,
      over: done ? [] : [`${rise}% higher`],
      under: done ? [] : [`${100 - rise}% lower`],
    },
    {
      move: view.low,
      text: value(view.low),
      size: number,
      over: worth(view.low),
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
              view.low <= data.result && data.result <= view.high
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
    begin = Math.floor(edge / m.cell);
  const clear = (column, way) =>
    (way > 0 ? m.top(base) > 44 : base > reach) &&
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

/** Draw the price so far and the possible prices ahead, seen from the moment of the view. */
function drawChart(svg, data, view, picked, fresh) {
  const m = measure(svg, data, view),
    { cell, top } = m,
    done = data.result !== null,
    side = cell - 2;
  const block = (column, index, name) =>
    `<rect x="${column * cell}" y="${top(index)}" width="${side}" height="${side}" rx="${cell > 6 ? 1.5 : 1}" class="${name}"/>`;
  const line = (x, name) => `<line x1="${x}" x2="${x}" y1="${first}" y2="${end}" class="${name}"/>`;
  const end = m.height - FOOT + 8,
    first = 12,
    edge = m.small ? 20 : 32,
    from = Math.max(m.night, m.column(view.time) + 1);
  let night = "",
    ahead = "",
    real = "";
  for (let column = 0; column < m.columns; column++) {
    if (column >= from) {
      const rows = [0.1, 0.25, 0.4, 0.6, 0.75, 0.9].map(part => m.row(view.limit(part, m.time(column))));
      for (let index = rows[0]; index <= rows[5]; index++)
        ahead += block(
          column,
          index,
          index >= rows[2] && index <= rows[3] ? "p3" : index >= rows[1] && index <= rows[4] ? "p2" : "p1",
        );
    }
    const rows = touched(m, column);
    for (let index = rows?.[0]; index <= rows?.[1]; index++)
      if (column < m.night) night += block(column, index, "ink");
      else real += block(column, index, "ink");
  }
  // Once the view has moved on, the range of 9:00 stays as an outline.
  const outline = [0.1, 0.9].map(part =>
    Array.from(
      { length: m.columns - m.night + 1 },
      (_, i) => `${(m.night + i) * cell - 1} ${m.exact(m.first.limit(part, m.time(m.night + i - 1))).toFixed(1)}`,
    ).join("L"),
  );
  const zero = top(m.row(0)) + side / 2,
    split = m.night * cell - 1,
    open = m.column(+new Date(data.opening)) * cell - 1,
    right = m.width - m.label + (m.small ? 12 : 24);
  const found = findPlace(m, edge),
    spot = picked ? m.column(+new Date(picked.time)) * cell + side / 2 : null,
    last = m.known.at(-1),
    fixed = done || m.at >= +new Date(data.opening) - 18e5;
  svg.innerHTML = `
    ${spot === null ? "" : `<rect x="${spot - 1.5}" y="${first}" width="3" height="${end - first}" class="p3"/>`}
    <g class="${fresh ? "ahead" : ""}">${ahead}${view.time > m.at ? outline.map(one => `<path d="M${one}" class="outline"/>`).join("") : ""}${real}</g>
    <g class="${fresh ? "night" : ""}">${night}</g>
    <line x1="0" x2="${right - 12}" y1="${zero}" y2="${zero}" class="zero"/>
    ${line(split, "made")}${open - split > 12 ? line(open, "open") : ""}
    ${words(split - 8, first + 9, fixed ? "Forecast made" : `Now ${price(data, data.gap)}`, 'text-anchor="end"')}
    ${open + 68 < right || !m.small ? words(open + 8, first + 9, "Opening") : ""}
    ${data.tick ? `<circle cx="${m.column(last[0]) * cell + side / 2}" cy="${top(m.row(last[1])) + side / 2}" r="${side}" class="now"/>` : ""}
    ${done ? `<rect x="${(m.columns - 1) * cell - 3}" y="${top(m.row(data.result)) - 3}" width="${side + 6}" height="${side + 6}" rx="3" class="result"/>` : ""}
    ${found ? words(found.left, zero + (found.above ? -10 : 20), "Last close") : ""}
    ${drawNumbers(m, data, view, right)}
    ${words(edge, m.height - 8, moment(data.start))}${words(m.columns * cell, m.height - 8, `Close, ${moment(data.closing)}`, 'text-anchor="end"')}`;
  svg.setAttribute(
    "aria-label",
    `${data.name} since the last close at ${price(data, 0)}. Likely close ${price(data, view.low)} to ${price(data, view.high)}. The chance of a higher close is ${Math.round(100 * view.chance)}%.${done ? ` It closed at ${price(data, data.result)}.` : ""}`,
  );
  return m;
}

/** Draw the price around a story in blocks, black before it and pink after it. Without a moment it is the whole price. */
function trace(prices, moment = null, rows = 14) {
  const times = prices.map(one => +new Date(one[0])),
    moves = prices.map(one => one[1]),
    hour = 36e5,
    from = moment ? Math.max(times[0], moment - 3 * hour) : times[0],
    to = moment ? Math.min(times.at(-1), moment + 5 * hour) : times.at(-1),
    columns = 64;
  if (!(to > from)) return "";
  const at = column => from + ((to - from) * column) / columns,
    values = Array.from({ length: columns + 1 }, (_, i) => between(times, moves, at(i))),
    middle = (Math.min(...values) + Math.max(...values)) / 2,
    reach = Math.max(0.25, (Math.max(...values) - Math.min(...values)) / 2),
    row = move => Math.round(((middle + reach - move) / (2 * reach)) * (rows - 1));
  let blocks = "";
  for (let i = 0; i < columns; i++) {
    const [top, end] = [row(values[i]), row(values[i + 1])].sort((a, b) => a - b);
    for (let y = top; y <= end; y++)
      blocks += `<rect x="${5 * i}" y="${5 * y}" width="4" height="4" rx="0.8" class="${moment && at(i) >= moment ? "p3" : "ink"}"/>`;
  }
  return `<svg class="trace" viewBox="0 0 ${5 * columns} ${5 * rows}" aria-hidden="true">${blocks}</svg>`;
}

/** Draw a small line for another market. */
function spark(values) {
  const low = Math.min(...values),
    high = Math.max(...values),
    y = value => 18 - (16 * (value - low)) / (high - low || 1);
  const points = values
    .map((value, i) => `${((100 * i) / (values.length - 1 || 1)).toFixed(1)} ${y(value).toFixed(1)}`)
    .join("L");
  return `<svg viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true"><path d="M${points}" fill="none" stroke="#161616" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}

/** Draw one past range with the real close as a black block. */
function bar(row, most) {
  const x = move => 50 + 50 * Math.max(-1, Math.min(1, move / most)),
    span = (a, b, name) => `<i class="${name}" style="left:${x(a)}%;width:${x(b) - x(a)}%"></i>`;
  return `<span class="bar">${span(row.edges[0], row.edges[4], "p1")}${span(row.edges[1], row.edges[3], "p2")}<i class="real ${inside(row) ? "" : "missed"}" style="left:${x(row.change)}%"></i></span>`;
}
