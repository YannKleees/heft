/* The hint button: arrows show what is what, and pointing at a part explains it. */

const hint = (() => {
  const layer = document.querySelector("#hint"),
    canvas = layer.querySelector("svg"),
    card = layer.querySelector("p");
  let parts = [],
    shown = null;

  const small = () => window.innerWidth <= 800;

  /** Describe an element of the page. */
  function element(id, name, text) {
    const range = document.createRange();
    range.selectNodeContents($(id));
    const box = id === "verdict" ? range.getBoundingClientRect() : $(id).getBoundingClientRect();
    return box.width && { name, text, box, x: box.left + Math.min(28, box.width / 2), y: box.bottom + 2 };
  }

  /** Find the parts of the page and of the chart, the small ones last. */
  function find() {
    const area = $("plot").getBoundingClientRect(),
      { cell, columns, night } = grid,
      left = column => area.left + column * cell,
      height = move => area.top + grid.top(grid.row(move)) + cell / 2,
      from = Math.max(night, grid.column(view.time) + 1),
      room = columns - from,
      at = from + Math.floor(0.72 * room),
      edge = part => height(view.limit(part, grid.time(at))),
      box = (x, y, width, tall) => new DOMRect(x, y, width, tall),
      done = data.result !== null,
      found = [
        element("pick", "Stock", "Choose one of 12 stocks or the Nasdaq 100."),
        element("verdict", "The answer", `${$("verdict").title} Normal means at least 3 of 10.`),
        element("stake", "Your money", "Type what you have in the stock. All amounts follow."),
        element("replay", "Replay", "Plays a finished day in ten seconds."),
      ];
    const black = Math.floor(0.3 * night),
      price = between(...[0, 1].map(i => grid.known.map(one => one[i])), grid.time(black));
    found.push({
      name: "Real price",
      text: "What the price has done since the last close.",
      box: box(area.left, area.top + 24, night * cell, area.height - 60),
      x: left(black),
      y: height(price),
      label: "Real price",
    });
    if (room > 12)
      [
        [0.1, 0.9, "8 of 10", "8 of 10 closes land in the pink area."],
        [0.25, 0.75, "5 of 10", "Half of all closes land in the two darker shades."],
        [0.4, 0.6, "2 of 10", "The darkest part is the most likely one. 2 of 10 closes land here."],
      ].forEach(([low, high, label, text], i) => {
        const top = edge(high);
        found.push({
          name: label,
          text,
          box: box(left(from), top - cell / 2, room * cell, edge(low) - top + cell),
          x: left(at - 5 * i),
          y: i < 2 ? top : (top + edge(low)) / 2,
          label,
        });
      });
    const line = (time, name, text) => {
      const x = left(grid.column(+new Date(time)));
      return { name, text, box: box(x - 10, area.top, 20, area.height - 36), x, y: area.top + area.height * 0.8 };
    };
    if (new Date(data.opening) - new Date(data.at) > 18e5)
      found.push(
        line(data.opening, "Opening", "The stock exchange in New York opens. From here on the range grows faster."),
      );
    found.push(
      {
        name: "Last close",
        text: "The dotted line is the price at the last close. Above it you are up, below it you are down.",
        box: box(area.left, height(0) - 8, night * cell, 16),
        x: left(4),
        y: height(0),
      },
      ...[
        [view.high, "Upper edge", "1 of 10 days ends higher than this."],
        [view.low, "Lower edge", "1 of 10 days ends lower than this."],
      ].map(([move, name, text]) => ({
        name,
        text,
        box: box(left(columns) + 4, height(move) - (done ? 22 : 46), area.right - left(columns) - 8, done ? 44 : 92),
        x: left(columns),
        y: height(move),
      })),
    );
    if (done)
      found.push({
        name: "Close",
        text: "Where the price really ended.",
        box: box(left(columns) - 16, height(data.result) - 24, area.right - left(columns), 48),
        x: left(columns),
        y: height(data.result),
      });
    for (const [link, name, text] of [
      ["news", "News", "Opens the newspaper. Every headline links to its article."],
      ["record", "Record", "Every past forecast, also the wrong ones."],
      ["markets", "Markets", "How the other stocks move right now."],
      ["proof", "Proof", "Tests against simple rules."],
    ]) {
      const area = document.querySelector(`footer a[href="#${link}"]`).getBoundingClientRect();
      found.push({ name, text, box: area, x: area.left + area.width / 2, y: area.top + 10 });
    }
    parts = found.filter(Boolean);
    // On a phone the tour stays short.
    if (small())
      parts = [
        "The answer",
        "Your money",
        "Real price",
        "2 of 10",
        "8 of 10",
        "Upper edge",
        "Lower edge",
        "News",
        "Proof",
      ]
        .map(name => parts.find(part => part.name === name))
        .filter(Boolean);
  }

  /** Draw a curved arrow that ends at a part. */
  function arrow(fromX, fromY, x, y, wait = 0) {
    const bend = x < fromX ? -0.22 : 0.22,
      middleX = (fromX + x) / 2 - (y - fromY) * bend,
      middleY = (fromY + y) / 2 + (x - fromX) * bend,
      way = Math.atan2(y - middleY, x - middleX),
      wing = turn => `${x - 10 * Math.cos(way + turn)} ${y - 10 * Math.sin(way + turn)}`,
      style = `style="animation-delay:${wait}s"`;
    return `<path pathLength="1" ${style} d="M${fromX} ${fromY}Q${middleX} ${middleY} ${x} ${y}"/><path pathLength="1" ${style} d="M${wing(0.5)}L${x} ${y}L${wing(-0.5)}"/>`;
  }

  /** Find a free height for a word beside the real price: above it or, with more room there, below it. */
  function place(area) {
    const rows = grid.known
        .filter(one => one[0] <= grid.time(Math.floor(0.3 * grid.night) + 14))
        .map(one => area.top + grid.top(grid.row(one[1]))),
      [top, end] = [Math.min(...rows), Math.max(...rows)],
      above = top - area.top > area.bottom - end;
    return above ? [true, Math.max(area.top + 48, top - 44)] : [false, Math.min(area.bottom - 44, end + 64)];
  }

  /** Mark all parts and draw the first arrows. On a phone the parts come one after the other. */
  function overview() {
    shown = null;
    if (small()) return explain(parts[0]);
    card.hidden = true;
    const area = $("plot").getBoundingClientRect(),
      start = area.left + Math.max(grid.night, grid.column(view.time) + 1) * grid.cell + 14;
    let shades = 0;
    const drawn = parts.map((part, i) => {
      if (!part.label) return `<circle cx="${part.x}" cy="${part.y}" r="5"/>`;
      const pink = part.label.includes("10"),
        x = pink ? start : part.x + 28,
        [above, y] = pink ? [false, area.top + 52 + 26 * shades++] : place(area),
        wide = 8.2 * part.label.length;
      return `${pink ? arrow(x + wide, y - 5, part.x, part.y, 0.12 * i) : arrow(x + wide / 2, y + (above ? 6 : -16), part.x + 4, part.y + (above ? -10 : 10), 0.12 * i)}<text x="${x}" y="${y}">${part.label}</text>`;
    });
    canvas.innerHTML = drawn.join("");
  }

  /** Explain one part. */
  function explain(part) {
    if (part === shown) return;
    if (!part) return overview();
    shown = part;
    card.replaceChildren(make("b", part.name), document.createTextNode(part.text));
    card.hidden = false;
    const { x, y, width: wide, height: tall } = part.box,
      frame = `<rect x="${x}" y="${y}" width="${wide}" height="${tall}" rx="6"/>`;
    if (small()) {
      const { innerWidth: w, innerHeight: h } = window;
      card.append(make("span", `${parts.indexOf(part) + 1}/${parts.length}`));
      Object.assign(card.style, y + tall / 2 > h * 0.55 ? { top: "64px", bottom: "" } : { top: "", bottom: "72px" });
      canvas.innerHTML = `<path class="shade" d="M0 0H${w}V${h}H0ZM${x} ${y}V${y + tall}H${x + wide}V${y}Z"/>${frame}`;
      return;
    }
    const { innerWidth: width, innerHeight: height } = window,
      right = part.x < width / 2,
      below = part.y < height / 2,
      keep = (value, most) => Math.max(12, Math.min(most - 12, value)),
      cardX = keep(right ? part.x + 56 : part.x - 56 - card.offsetWidth, width - card.offsetWidth),
      cardY = keep(below ? part.y + 56 : part.y - 56 - card.offsetHeight, height - card.offsetHeight);
    card.style.left = `${cardX}px`;
    card.style.top = `${cardY}px`;
    const start = Math.max(cardX + 16, Math.min(cardX + card.offsetWidth - 16, part.x + (right ? 40 : -40)));
    canvas.innerHTML = frame + arrow(start, below ? cardY : cardY + card.offsetHeight, part.x, part.y);
  }

  /** Find the smallest part under the pointer. */
  function under({ clientX: x, clientY: y }) {
    const size = part => part.box.width * part.box.height;
    return parts
      .filter(({ box }) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)
      .sort((a, b) => size(a) - size(b))[0];
  }

  /** Start or end the hints. */
  function toggle(on) {
    if (on === !layer.hidden) return;
    if (on) {
      if (playing) stop();
      if (location.hash) location.hash = "";
    }
    $("help").ariaPressed = on;
    layer.hidden = !on;
    // The chart needs a moment to take the room of a closed drawer.
    if (on)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          find();
          overview();
        }),
      );
  }

  /** Go to the next or the last explanation with the keyboard. */
  function step(by) {
    explain(parts.at((parts.indexOf(shown) + by + (shown || by > 0 ? 0 : 1) + parts.length) % parts.length));
  }

  layer.onpointermove = event => event.pointerType === "mouse" && explain(under(event));
  layer.onclick = event => {
    if (!small()) return event.pointerType === "mouse" ? toggle(false) : explain(under(event));
    const next = parts[parts.indexOf(shown) + 1];
    next ? explain(next) : toggle(false);
  };
  return { toggle, step };
})();
