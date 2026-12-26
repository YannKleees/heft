/* Drawing helpers. All moves are in percent since the last close. */

const RIGHT = 66, FOOT = 58;  // room for the price labels and for the news lane

/** Join points to an SVG path. */
const path = points => `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`;

/** Build a function that maps a moment to a position. The forecast always gets 42% of the width. */
function timeline(data, width) {
  const start = +new Date(data.start), at = +new Date(data.at), end = +new Date(data.closing), split = (width - RIGHT) * 0.58;
  const x = time => time <= at ? split * (time - start) / (at - start) : split + (width - RIGHT - split) * (time - at) / (end - at);
  return Object.assign(x, { split, end: width - RIGHT });
}

/** Draw the night, the forecast and, when it is over, the session itself. */
function drawChart(svg, data, picked, fresh) {
  const { width, height } = svg.getBoundingClientRect(), x = timeline(data, width), at = +new Date(data.at);
  const price = data.price.map(([time, move]) => [+new Date(time), move]);
  const before = [...price.filter(([time]) => time < at), [at, data.gap]], after = price.filter(([time]) => time > at);
  const last = data.fan.at(-1), all = [0, ...price.map(one => one[1]), last[0], last[4], data.result ?? 0];
  const low = Math.min(...all), high = Math.max(...all), y = move => 26 + (height - FOOT - 44) * (high - move) / (high - low);
  const value = move => Math.round(data.close * (1 + move / 100)).toLocaleString("en");
  const times = data.times.map(time => x(+new Date(time)));
  const band = (a, b) => `${path(times.map((left, i) => [left, y(data.fan[i][b])]))}L${path(times.map((left, i) => [left, y(data.fan[i][a])]).reverse()).slice(1)}Z`;
  const done = data.result !== null, middle = y(last[2]), lane = height - FOOT + 26;

  // Labels at the right edge: keep them at least 17 pixels apart.
  const marks = [[last[4], ""], [last[0], ""], ...(done ? [[data.result, "strong"]] : [[last[2], "strong"]])].map(([move, name]) => ({ y: y(move), text: value(move), name })).sort((a, b) => a.y - b.y);
  marks.forEach((mark, i) => { if (i) mark.y = Math.max(mark.y, marks[i - 1].y + 17); });

  // The label of the last close goes to the side where the price leaves room.
  const near = before.filter(([time]) => x(time) < 130).map(([, move]) => y(move) - y(0));
  const above = near.filter(gap => gap < -3 && gap > -26).length <= near.filter(gap => gap > 3 && gap < 26).length;
  const line = (x1, y1, x2, y2, style) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${style}/>`;
  const text = (left, top, words, more = "") => `<text x="${left}" y="${top}" ${more}>${words}</text>`;
  const open = x(+new Date(data.opening)), draw = fresh ? 'class="draw"' : "", unfold = fresh ? 'class="open"' : "";
  const spot = picked && +new Date(picked.time), known = spot && before.findLast(([time]) => time <= spot);
  svg.innerHTML = `
    <g ${unfold}><path d="${band(0, 4)}" fill="#fbe3f1"/><path d="${band(1, 3)}" fill="#f6b7dd"/>
      <path d="${path(times.map((left, i) => [left, y(data.fan[i][2])]))}" fill="none" stroke="#a3176f" stroke-width="1.5" stroke-dasharray="4 5"/></g>
    ${line(0, y(0), x.end, y(0), 'stroke="#8c8a94" stroke-dasharray="1 5" stroke-width="1.5" stroke-linecap="round"')}
    ${line(x.split, 14, x.split, height - FOOT + 10, 'stroke="#161616"')}
    ${text(x.split - 8, 12, done || at >= +new Date(data.opening) - 18e5 ? "Forecast made" : "Now", 'text-anchor="end"')}
    ${open - x.split > 24 ? line(open, 22, open, height - FOOT + 10, 'stroke="#c9c6ce"') : ""}
    ${text(open + 6, 12, "Opening")}
    ${spot ? line(x(spot), known ? y(known[1]) : 26, x(spot), lane - 9, 'stroke="#a3176f"') : ""}
    <path ${draw} d="${path(before.map(([time, move]) => [x(time), y(move)]))}" fill="none" stroke="#161616" stroke-width="2.4" stroke-linejoin="round"/>
    ${after.length ? `<path ${unfold} d="${path([[at, data.gap], ...after, ...(done ? [[+new Date(data.closing), data.result]] : [])].map(([time, move]) => [x(time), y(move)]))}" fill="none" stroke="#161616" stroke-width="2.4" stroke-linejoin="round"/>` : ""}
    ${spot && known ? `<circle cx="${x(spot)}" cy="${y(known[1])}" r="5" fill="#a3176f"/>` : ""}
    <circle cx="${done ? x.end : x.split}" cy="${y(done ? data.result : data.gap)}" r="6" fill="#161616" stroke="#fff" stroke-width="2"/>
    ${text(0, y(0) + (above ? -8 : 18), `Last close ${value(0)}`, 'class="halo"')}
    ${marks.map(mark => text(x.end + 10, mark.y + 5, mark.text, `class="${mark.name}"`)).join("")}
    ${line(0, lane, x.end, lane, 'stroke="#dddce2"')}
    ${data.stories.map(story => line(x(+new Date(story.time)), lane - 4, x(+new Date(story.time)), lane + 4, 'stroke="#a9a6b1" stroke-width="1.5"')).join("")}
    ${text(0, height - 6, moment(data.start))}${text(x.end, height - 6, `Close, ${moment(data.closing)}`, 'text-anchor="end"')}`;
  svg.setAttribute("aria-label", `Nasdaq 100 since the last close and the likely range for the close, ${value(last[0])} to ${value(last[4])}`);
  return { x, lane };
}

/** Draw a small line for another market. */
function spark(values) {
  const low = Math.min(...values), high = Math.max(...values), y = value => 28 - 26 * (value - low) / (high - low || 1);
  return `<svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d="${path(values.map((value, i) => [100 * i / (values.length - 1), y(value)]))}" fill="none" stroke="#161616" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}

/** Draw all past ranges with the real close as a dot. */
function drawRecord(svg, sessions, day, choose) {
  const { width, height } = svg.getBoundingClientRect(), step = width / sessions.length, thick = Math.min(9, step * 0.6);
  const most = Math.max(...sessions.flatMap(row => [...row.edges, row.change].map(Math.abs))), y = move => height / 2 - move / most * (height / 2 - 5);
  svg.innerHTML = `<line x1="0" x2="${width}" y1="${height / 2}" y2="${height / 2}" stroke="#c9c6ce"/>` + sessions.map((row, i) => {
    const middle = step * (i + 0.5), inside = row.edges[0] <= row.change && row.change <= row.edges[4];
    const name = `${date(row.day)}: closed ${signed(row.change)}, ${inside ? "inside" : "outside"} the range`;
    return `<g tabindex="0" role="button" data-day="${row.day}" aria-label="${name}" aria-current="${row.day === day}"><title>${name}</title>
      <rect class="hit" x="${step * i}" y="0" width="${step}" height="${height}" rx="4"/>
      <rect x="${middle - thick / 2}" y="${y(row.edges[4])}" width="${thick}" height="${y(row.edges[0]) - y(row.edges[4])}" rx="${thick / 2}" fill="#f6b7dd"/>
      <circle cx="${middle}" cy="${y(row.change)}" r="3.6" fill="${inside ? "#161616" : "#a3176f"}"/></g>`;
  }).join("");
  svg.querySelectorAll("g").forEach(one => {
    one.onclick = () => choose(one.dataset.day);
    one.onkeydown = event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(one.dataset.day); } };
  });
}
