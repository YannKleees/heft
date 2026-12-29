/* The chart in blocks or, as a setting, with a line. All moves are in percent since the last close. */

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
  const label = small ? 68 : 92,
    columns = Math.floor((width - label) / cell),
    night = Math.round(columns * 0.5),
    ahead = columns - night;
  const time = column =>
    column < night ? start + ((at - start) * column) / (night - 1) : at + ((end - at) * (column - night + 1)) / ahead;
  const column = when =>
    when <= at
      ? Math.round(((when - start) / (at - start)) * (night - 1))
      : Math.min(columns - 1, night - 1 + Math.round(((when - at) / (end - at)) * ahead));
  return { width, height, small, cell, row, top, exact, columns, night, time, column, known, at, first, low, high: Math.max(...all) };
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

/** Draw the price axis: lines at round prices and a tag for each price that matters. */
function drawAxis(right, y, low, high, write, tags) {
  const rough = (high - low) / 6,
    ten = 10 ** Math.floor(Math.log10(rough)),
    step = ten * ([1, 2, 5, 10].find(one => one * ten >= rough) ?? 10),
    ticks = Array.from({ length: Math.floor(high / step) - Math.ceil(low / step) + 1 }, (_, i) => (Math.ceil(low / step) + i) * step);
  const placed = tags.map(tag => ({ ...tag, y: y(tag.price) })).sort((a, b) => a.y - b.y);
  placed.forEach((tag, i) => {
    if (i) tag.y = Math.max(tag.y, placed[i - 1].y + 24);
  });
  const lines = ticks.map(one => {
    const free = placed.every(tag => Math.abs(tag.y - y(one)) > 20);
    return `<line x1="0" x2="${right}" y1="${y(one)}" y2="${y(one)}" class="grid"/>${free ? words(right + 8, y(one) + 4, write(one)) : ""}`;
  });
  return {
    lines: lines.join(""),
    tags: placed
      .map(
        tag =>
          `<rect x="${right + 1}" y="${tag.y - 11}" width="${write(tag.price).length * 7.4 + 13}" height="22" rx="2" class="${tag.name}"/>${words(right + 8, tag.y + 5, write(tag.price), `class="tag ${tag.name}-text"`)}`,
      )
      .join(""),
  };
}

/** Draw prices as candles, one for every few pixels. Each one opens where the one before closed. */
function drawCandles(points, y, wide = 8) {
  const groups = new Map();
  points.forEach(([x, value]) => {
    const key = Math.floor(x / wide);
    groups.set(key, [...(groups.get(key) ?? []), value]);
  });
  let open = points[0]?.[1];
  return [...groups]
    .map(([key, values]) => {
      const close = values.at(-1),
        all = [open, ...values],
        [top, end] = [Math.max(open, close), Math.min(open, close)].map(y),
        x = key * wide,
        name = close < open ? "fell" : "rose";
      open = close;
      return `<g class="${name}"><rect x="${x + wide / 2 - 1.5}" y="${y(Math.max(...all))}" width="1" height="${Math.max(1, y(Math.min(...all)) - y(Math.max(...all)))}"/><rect x="${x}" y="${top}" width="${wide - 2}" height="${Math.max(1.5, end - top)}"/></g>`;
    })
    .join("");
}

/** Draw the price and the possible prices in blocks. */
function drawBlocks(m, view) {
  const { cell } = m,
    side = cell - 2,
    from = Math.max(m.night, m.column(view.time) + 1);
  const block = (column, index, name) =>
    `<rect x="${column * cell}" y="${m.top(index)}" width="${side}" height="${side}" rx="${cell > 6 ? 1.5 : 1}" class="${name}"/>`;
  let ahead = "",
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
    for (let index = rows?.[0]; index <= rows?.[1]; index++) real += block(column, index, "ink");
  }
  return { ahead, real };
}

/** Draw the price so far and the possible prices ahead, seen from the moment of the view. */
function drawChart(svg, data, view, picked, fresh) {
  const m = measure(svg, data, view),
    { cell } = m,
    done = data.result !== null,
    end = m.height - FOOT + 8,
    first = 12,
    split = m.night * cell - 1,
    right = m.columns * cell,
    start = +new Date(data.start),
    close = +new Date(data.closing);
  const x = time =>
    time <= m.at
      ? (split * (time - start)) / (m.at - start)
      : split + ((m.columns * cell - split) * (time - m.at)) / (close - m.at);
  const point = ([time, move]) => `${x(time).toFixed(1)} ${m.exact(move).toFixed(1)}`,
    line = (x, name) => `<line x1="${x}" x2="${x}" y1="${first}" y2="${end}" class="${name}"/>`,
    from = Math.max(m.at, view.time),
    times = Array.from({ length: 49 }, (_, i) => from + ((close - from) * i) / 48),
    side = part => times.map(time => [time, view.limit(part, time)]);
  const area = (low, high, name) =>
    `<path d="M${[...side(high), ...side(low).reverse()].map(point).join("L")}Z" class="${name}"/>`;
  // Once the view has moved on, the range of 9:00 stays as an outline.
  const outline = [0.1, 0.9].map(part =>
    Array.from({ length: 49 }, (_, i) => m.at + ((close - m.at) * i) / 48)
      .map(time => point([time, m.first.limit(part, time)]))
      .join("L"),
  );
  const prices = m.known.filter(one => one[0] >= start).map(point).join("L"),
    { ahead, real } =
      settings.chart === "blocks"
        ? drawBlocks(m, view)
        : {
            ahead: from < close ? area(0.1, 0.9, "p1") + area(0.25, 0.75, "p2") : "",
            real:
              settings.chart === "candles"
                ? drawCandles(
                    m.known.filter(one => one[0] >= start).map(([time, move]) => [x(time), move]),
                    m.exact,
                  )
                : `<path d="M${prices}" class="price"/>`,
          },
    zero = m.exact(0),
    open = x(+new Date(data.opening));
  const seen = move => m.exact(move) > first && m.exact(move) < end;
  // The price at which the practice money went in.
  const held = !done && data.day === past.coming ? account.held[data.asset] : null,
    entry = held ? 100 * (held.paid / held.shares / data.close - 1) : null,
    bought =
      held && seen(entry)
        ? `<line x1="${split}" x2="${m.columns * cell}" y1="${m.exact(entry)}" y2="${m.exact(entry)}" class="bought"/>${Math.abs(m.exact(entry) - m.exact(m.known.at(-1)[1])) < 16 ? "" : words(m.columns * cell - 6, m.exact(entry) - 7, `Bought ${price(data, entry)}`, 'text-anchor="end" class="bought-name"')}`
        : "";
  const cost = move => data.close * (1 + move / 100),
    where = one => m.exact(100 * (one / data.close - 1)),
    last = m.known.at(-1),
    latest = done ? data.result : last[1],
    axis = drawAxis(right, where, cost(m.low), cost(m.high), one => price(data, 100 * (one / data.close - 1)), [
      { price: cost(view.high), name: "edge" },
      { price: cost(view.low), name: "edge" },
      { price: cost(latest), name: latest < 0 ? "fell" : "rose" },
    ]);
  const spot = picked ? x(+new Date(picked.time)) : null;
  svg.innerHTML = `
    ${axis.lines}
    ${spot === null ? "" : `<rect x="${spot - 1.5}" y="${first}" width="3" height="${end - first}" class="p3"/>`}
    <g class="${fresh ? "ahead" : ""}">${ahead}${view.time > m.at ? outline.map(one => `<path d="M${one}" class="outline"/>`).join("") : ""}</g>
    <g class="${fresh ? "night" : ""}">${real}</g>
    ${bought}
    <line x1="0" x2="${right}" y1="${zero}" y2="${zero}" class="zero"/>
    ${line(split, "made")}${open - split > 12 ? line(open, "open") : ""}
    ${data.tick ? `<circle cx="${x(last[0])}" cy="${m.exact(last[1])}" r="6" class="now"/>` : ""}
    ${done ? `<circle cx="${m.columns * cell}" cy="${m.exact(data.result)}" r="6" class="result"/>` : ""}
    ${axis.tags}
    ${words(8, m.height - 8, moment(data.start))}
    ${words(open + 6, m.height - 8, clock(data.opening))}
    ${words(right, m.height - 8, clock(data.closing), 'text-anchor="end"')}`;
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
  return `<svg viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true"><path d="M${points}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}

/** Draw one past range with the real close as a black block. */
function bar(row, most) {
  const x = move => 50 + 50 * Math.max(-1, Math.min(1, move / most)),
    span = (a, b, name) => `<i class="${name}" style="left:${x(a)}%;width:${x(b) - x(a)}%"></i>`;
  return `<span class="bar">${span(row.edges[0], row.edges[4], "p1")}${span(row.edges[1], row.edges[3], "p2")}<i class="real ${inside(row) ? "" : "missed"}" style="left:${x(row.change)}%"></i></span>`;
}
