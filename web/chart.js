/* The chart is a grid of blocks. All moves are in percent since the last close. */

const TOP = 22, FOOT = 26;

/** Interpolate y at x between sorted points. */
function between(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  const i = xs.findIndex(one => one >= x);
  return i < 0 ? ys.at(-1) : ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
}

/** Measure the grid: night, forecast and the 50 possible closes. */
function measure(svg, data) {
  const width = Math.max(300, svg.clientWidth), height = Math.max(200, svg.clientHeight), small = width < 600, cell = small ? 6 : 8;
  const start = +new Date(data.start), at = +new Date(data.at), end = +new Date(data.closing);
  const price = data.price.map(([time, move]) => [+new Date(time), move]), known = price.concat([[at, data.gap]]).sort((a, b) => a[0] - b[0]);
  const all = [0, ...known.map(one => one[1]), data.closes[1], data.closes.at(-2), data.result ?? 0];
  const rows = Math.floor((height - TOP - FOOT) / cell), low = Math.min(...all), step = (Math.max(...all) - low) / (rows - 1);
  const row = move => Math.max(0, Math.min(rows - 1, Math.round((move - low) / step))), top = index => TOP + (rows - 1 - index) * cell;
  const stacks = new Map();
  data.closes.forEach(move => stacks.set(row(move), [...stacks.get(row(move)) || [], move]));
  const label = small ? 56 : 62, pile = Math.max(...[...stacks.values()].map(one => one.length)) * cell;
  const columns = Math.floor((width - label - pile - 2 * cell) / cell), night = Math.round(columns * 0.56), ahead = columns - night;
  const time = column => column < night ? start + (at - start) * column / (night - 1) : at + (end - at) * (column - night + 1) / ahead;
  const column = when => when <= at ? Math.round((when - start) / (at - start) * (night - 1)) : Math.min(columns - 1, night - 1 + Math.round((when - at) / (end - at) * ahead));
  return { width, height, cell, rows, low, step, row, top, stacks, columns, night, time, column, known, at, end, label, side: (columns + 1) * cell };
}

/** Chance that the price is inside one block at a moment ahead. */
function odds(data, m, column, index) {
  const share = (column - m.night + 1) / (m.columns - m.night), place = share * (data.spreads.length - 1), i = Math.min(data.spreads.length - 2, Math.floor(place));
  const spread = data.spreads[i] + (data.spreads[i + 1] - data.spreads[i]) * (place - i), middle = data.gap + data.shift * share;
  const below = move => spread ? between(data.shape, data.levels, (move - middle) / spread) : +(move > middle);
  const level = m.low + index * m.step;
  return below(level + m.step / 2) - below(level - m.step / 2);
}

/** Rows that the price touched in one column. */
function touched(m, column) {
  const from = m.time(column - 1), to = m.time(column), inside = m.known.filter(([time]) => time > from && time <= to).map(one => one[1]);
  const latest = m.known.findLast(([time]) => time <= from), next = m.known.find(([time]) => time >= to);
  if (!next) return null;
  const edge = when => { const a = m.known.findLast(([time]) => time <= when) || m.known[0], b = m.known.find(([time]) => time >= when); return a[0] === b[0] ? a[1] : a[1] + (b[1] - a[1]) * (when - a[0]) / (b[0] - a[0]); };
  const moves = [...inside, ...(latest ? [edge(from)] : []), edge(to)].map(m.row);
  return [Math.min(...moves), Math.max(...moves)];
}

/** Draw the night, the forecast and the 50 possible closes. */
function drawChart(svg, data, picked, fresh) {
  const m = measure(svg, data), { cell, top } = m, done = data.result !== null, size = cell - 2;
  const value = move => Math.round(data.close * (1 + move / 100)).toLocaleString("en");
  const block = (left, index, name, more = "") => `<rect x="${left}" y="${top(index)}" width="${size}" height="${size}" rx="${cell > 6 ? 1.5 : 1}" class="${name}" ${more}/>`;
  const text = (left, y, words, more = "") => `<text x="${left}" y="${y}" ${more}>${words}</text>`;
  let night = "", ahead = "", real = "";
  for (let column = 0; column < m.columns; column++) {
    const rows = touched(m, column);
    if (rows) for (let index = rows[0]; index <= rows[1]; index++) {
      if (column < m.night) night += block(column * cell, index, "", 'fill="#161616"'); else real += block(column * cell, index, "", 'fill="#161616"');
    }
    if (column < m.night) continue;
    const chances = Array.from({ length: m.rows }, (_, index) => odds(data, m, column, index)), most = Math.max(...chances);
    chances.forEach((chance, index) => { const part = chance / most; if (part > 0.12) ahead += block(column * cell, index, part > 0.85 ? "p3" : part > 0.5 ? "p2" : "p1"); });
  }
  let pile = "";
  m.stacks.forEach((moves, index) => moves.forEach((move, i) => { pile += block(m.side + i * cell, index, move > 0 ? "p3" : "", move > 0 ? "" : 'fill="#918e87"'); }));
  const zero = top(m.row(0)) + size / 2, split = m.night * cell - 1, open = m.column(+new Date(data.opening)) * cell - 1, right = m.width - m.label + 6;
  const marks = [[data.edges[4], ""], [data.edges[0], ""], [0, ""], ...(done ? [[data.result, "strong"]] : [])].map(([move, name]) => ({ y: top(m.row(move)) + size, text: value(move), name })).sort((a, b) => a.y - b.y);
  marks.forEach((mark, i) => { if (i) mark.y = Math.max(mark.y, marks[i - 1].y + 15); });
  // The label of the last close goes to the side of the line with fewer black blocks.
  const near = Array.from({ length: Math.ceil(130 / cell) }, (_, column) => touched(m, column)).filter(Boolean).flat(), base = m.row(0);
  const above = near.filter(index => index > base && index < base + 4).length <= near.filter(index => index < base && index > base - 4).length;
  const spot = picked ? m.column(+new Date(picked.time)) * cell + size / 2 : null;
  svg.innerHTML = `
    <defs><pattern id="grid" width="${cell}" height="${cell}" y="${TOP}" patternUnits="userSpaceOnUse"><rect width="${size}" height="${size}" rx="1.5" fill="#f3f2ef"/></pattern></defs>
    <rect x="0" y="${TOP}" width="${m.columns * cell}" height="${m.rows * cell}" fill="url(#grid)"/>
    ${spot === null ? "" : `<rect x="${spot - size / 2}" y="${TOP}" width="${size}" height="${m.rows * cell - 2}" rx="1.5" fill="#cfccc5"/>`}
    <g class="${fresh ? "ahead" : ""}">${ahead}${real}${pile}</g><g class="${fresh ? "night" : ""}">${night}</g>
    <line x1="0" x2="${right - 8}" y1="${zero}" y2="${zero}" stroke="#161616" stroke-dasharray="1 5" stroke-width="1.6" stroke-linecap="round"/>
    <line x1="${split}" x2="${split}" y1="${TOP - 6}" y2="${TOP + m.rows * cell}" stroke="#161616" stroke-width="1.5"/>
    ${text(split - 6, 13, done || m.at >= +new Date(data.opening) - 18e5 ? "Forecast made" : "Now", 'text-anchor="end"')}
    ${open - split > 12 ? `<line x1="${open}" x2="${open}" y1="${TOP - 6}" y2="${TOP + m.rows * cell}" stroke="#8b8984"/>` : ""}
    ${text(open + 6, 13, "Opening")}
    ${done ? `<rect x="${(m.columns - 1) * cell - 3}" y="${top(m.row(data.result)) - 3}" width="${size + 6}" height="${size + 6}" rx="3" fill="#161616" stroke="#fff" stroke-width="2"/>` : ""}
    ${text(0, zero + (above ? -10 : 20), "Last close", 'class="halo"')}
    ${marks.map(mark => text(right, mark.y, mark.text, `class="number ${mark.name}"`)).join("")}
    ${text(0, m.height - 6, moment(data.start))}${text(m.columns * cell, m.height - 6, `Close, ${moment(data.closing)}`, 'text-anchor="end"')}`;
  svg.setAttribute("aria-label", `Nasdaq 100 since the last close at ${value(0)}. Likely close ${value(data.edges[0])} to ${value(data.edges[4])}. ${Math.round(100 * data.chance)} of 100 possible closes are higher.`);
  return m;
}

/** Draw a small line for another market. */
function spark(values) {
  const low = Math.min(...values), high = Math.max(...values), y = value => 18 - 16 * (value - low) / (high - low || 1);
  const points = values.map((value, i) => `${(100 * i / (values.length - 1)).toFixed(1)} ${y(value).toFixed(1)}`).join("L");
  return `<svg viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true"><path d="M${points}" fill="none" stroke="#161616" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}

/** Draw all past ranges with the real close as a black block. */
function drawRecord(svg, sessions, day, choose) {
  const { width, height } = svg.getBoundingClientRect(), step = width / sessions.length, thick = Math.min(8, step * 0.7);
  const most = Math.max(...sessions.flatMap(row => [...row.edges, row.change].map(Math.abs))), y = move => height / 2 - move / most * (height / 2 - 6);
  const focused = svg.contains(document.activeElement), current = sessions.some(row => row.day === day) ? day : sessions.at(-1).day;
  svg.innerHTML = sessions.map((row, i) => {
    const middle = step * (i + 0.5), inside = row.edges[0] <= row.change && row.change <= row.edges[4];
    const name = `${date(row.day)}: closed ${signed(row.change)}, ${inside ? "inside" : "outside"} the range${row.live ? ", written down in advance" : ""}`;
    return `<g tabindex="${row.day === current ? 0 : -1}" role="button" data-day="${row.day}" aria-label="${name}" aria-current="${row.day === day}"><title>${name}</title>
      <rect class="hit" x="${step * i}" y="0" width="${step}" height="${height}" rx="3"/>
      <rect x="${middle - thick / 2}" y="${y(row.edges[4])}" width="${thick}" height="${y(row.edges[0]) - y(row.edges[4])}" rx="2" class="p1"/>
      <rect x="${middle - thick / 2}" y="${y(row.edges[3])}" width="${thick}" height="${y(row.edges[1]) - y(row.edges[3])}" rx="2" class="p2"/>
      <rect x="${middle - thick / 2 - 1}" y="${y(row.change) - 2.5}" width="${thick + 2}" height="5" rx="1.5" fill="${inside ? "#161616" : "#fff"}" stroke="#161616" stroke-width="1.5"/>
      ${row.live ? `<circle cx="${middle}" cy="${height + 4}" r="3" class="p4"/>` : ""}</g>`;
  }).join("") + `<line x1="0" x2="${width}" y1="${height / 2}" y2="${height / 2}" stroke="#161616" stroke-dasharray="1 5" stroke-linecap="round" pointer-events="none"/>`;
  svg.querySelectorAll("g").forEach(one => {
    one.onclick = () => choose(one.dataset.day);
    one.onkeydown = event => {
      const next = { ArrowLeft: one.previousElementSibling, ArrowRight: one.nextElementSibling }[event.key];
      if (next?.dataset.day) next.focus();
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(one.dataset.day); }
    };
  });
  if (focused) svg.querySelector('[tabindex="0"]').focus();
}
