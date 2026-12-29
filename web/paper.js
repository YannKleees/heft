/* The news as a newspaper: a front page and pages to turn. The page turning comes from page-flip. */

const paper = (() => {
  const CALM = matchMedia("(prefers-reduced-motion: reduce)"),
    TURN = 900;
  let book = null,
    printed = "",
    pages = 0,
    issue = 0;

  /** Make a link or button that the library does not take for a turn of the page. */
  function press(node) {
    node.onmousedown = node.ontouchstart = event => event.stopPropagation();
    return node;
  }

  /** Name the publisher. The archive names a topic for some stories, then the site says more. */
  const publisher = story =>
    story.source === "AI Industry" ? new URL(story.url).hostname.replace(/^www\./, "") : story.source;

  /** Link a headline to its article. */
  function headline(story) {
    const title = make("h3"),
      link = press(make("a", story.title));
    Object.assign(link, { href: story.url, target: "_blank", rel: "noopener noreferrer", draggable: false });
    title.append(link);
    return title;
  }

  /** Print one story: the headline first, then who wrote it, when, and what the price did. */
  function article(story, late) {
    const box = make("article"),
      by = make("p", "", "by"),
      sounds = story.tone > 0.1 ? "good" : story.tone < -0.1 ? "bad" : "neutral";
    if (late.includes(story)) by.append(make("b", "New"));
    by.append(make("span", publisher(story)), make("time", moment(story.time)));
    if (story.move !== null) {
      const after = make("span", "30 min later ");
      after.append(make("b", signed(story.move)));
      by.append(after);
    }
    by.title = `Sounds ${sounds}.`;
    box.append(headline(story), by);
    return box;
  }

  /** Print a large story. Its chart leads to that moment in the main chart. */
  function feature(story, late, rows) {
    const box = article(story, late),
      show = press(make("button"));
    box.className = "feature";
    Object.assign(show, { title: "Show in the main chart", ariaLabel: "Show in the main chart" });
    show.draw = height => (show.innerHTML = trace(data.price, +new Date(story.time), height) || trace(data.price, null, height));
    show.draw(rows);
    show.onclick = () => {
      picked = story;
      location.hash = "";
      paint();
    };
    box.append(show);
    return box;
  }

  /** Print the title of the paper with the date and the stock. */
  function masthead() {
    const top = make("div", "", "masthead"),
      line = make("p", "", "dateline");
    line.append(make("span", date(data.day)), make("span", data.name));
    top.append(make("b", "The Morning Heft"), line);
    return top;
  }

  /** Lead with the price on a day without stories. */
  function quiet(rows) {
    const box = make("article", "", "feature"),
      chart = make("div");
    chart.draw = height => (chart.innerHTML = trace(data.price, null, height));
    chart.draw(rows);
    box.append(make("h3", $("verdict").textContent), make("p", `No headlines about ${data.name} since the last close.`, "by"), chart);
    return box;
  }

  /** Print the end of the paper: the other markets, the strongest first, the calendar and how the news counts. */
  function tables(weight) {
    const box = make("div", "", "tables"),
      notes = make("div", "", "notes"),
      moves = Object.entries(data.others)
        .filter(one => one[1].length)
        .sort((a, b) => b[1].at(-1) - a[1].at(-1));
    if (moves.length) {
      const list = make("ul", "", "moves");
      moves.forEach(([name, values]) => {
        const line = make("li", name);
        line.insertAdjacentHTML("beforeend", spark(values));
        line.append(make("span", signed(values.at(-1))));
        list.append(line);
      });
      list.style.setProperty("--rows", Math.ceil(moves.length / 2));
      box.append(make("h2", "Other markets"), list);
    }
    if (data.events.length) {
      const part = make("div"),
        list = make("ul");
      data.events.forEach(one => {
        const line = make("li", one.title);
        line.append(make("span", clock(one.time)));
        list.append(line);
      });
      part.append(make("h2", "US data today"), list);
      notes.append(part);
    }
    const part = make("div");
    part.append(make("h2", "How the news counts"), make("p", weight));
    notes.append(part);
    box.append(notes);
    return box;
  }

  /** Print the paper for a phone: one long page, with a large story before every few small ones. */
  function scroll(stories, late, weight) {
    const page = make("div", "", "page long");
    page.append(masthead());
    if (!stories.length) page.append(quiet(18));
    for (let i = 0; i < stories.length; i += 7) {
      const small = make("div", "", "small");
      small.append(...stories.slice(i + 1, i + 7).map(story => article(story, late)));
      page.append(feature(stories[i], late, i ? 12 : 18), small);
    }
    page.append(tables(weight));
    return page;
  }

  /** Lay the stories out on a number of pages. The pages after the first take up to a share of their height. Nothing if they do not fit. */
  function lay(stories, late, weight, count, share, host) {
    const room = host.clientHeight,
      sheets = Array.from({ length: count }, () => make("div", "", "sheet"));
    let next = 0;
    host.replaceChildren(...sheets);
    for (const [i, sheet] of sheets.entries()) {
      const last = i === count - 1,
        small = make("div", "", "small"),
        limit = i ? room * share : room;
      if (!i) sheet.append(masthead());
      if (!last) {
        if (i && !stories[next]) return null;
        sheet.append(stories[next] ? feature(stories[next++], late, 10) : quiet(10));
      }
      sheet.append(small);
      if (last) sheet.append(tables(weight));
      if (sheet.offsetHeight > room) return null;
      // Every inner page that follows needs a story of its own.
      while (stories.length - next > Math.max(0, count - 2 - i)) {
        const box = article(stories[next], late);
        small.append(box);
        if (sheet.offsetHeight > limit) {
          box.remove();
          break;
        }
        next++;
      }
    }
    return next < stories.length ? null : sheets;
  }

  /** Find the fewest pages that hold every story and spread the stories evenly. */
  function compose(stories, late, weight, host) {
    const most = stories.length + 2;
    // A page never holds more than eight stories, so many stories need no try with few pages.
    for (let count = Math.max(2, 2 * Math.floor(stories.length / 16)); count <= most; count += 2) {
      let best = null;
      for (const share of [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3]) {
        const sheets = lay(stories, late, weight, count, share, host);
        if (!sheets) break;
        best = sheets;
        if (count === 2) break;
      }
      if (!best) continue;
      host.replaceChildren(...best);
      return stretch(best, host);
    }
    return null;
  }

  /** Fill the space that is left: the charts grow, and the markets on the last page get a row and a line each. */
  function stretch(sheets, host) {
    const room = host.clientHeight,
      moves = sheets.at(-1).querySelector(".moves");
    for (const chart of host.querySelectorAll(".feature > :last-child")) {
      const rows = chart.firstChild.viewBox.baseVal.height / 5,
        spare = room - chart.closest(".sheet").offsetHeight;
      chart.draw(Math.min(44, rows + Math.floor((spare * 64) / chart.clientWidth)));
    }
    moves?.classList.add("lines");
    if (sheets.at(-1).offsetHeight > room) moves?.classList.remove("lines");
    sheets.at(-1).classList.add("full");
    return sheets;
  }

  /** Move the closed paper to the middle and say which page is open. */
  function settle(at = book.getCurrentPageIndex()) {
    const last = at >= pages - 1;
    $("book").style.setProperty("--shift", at === 0 ? "-25%" : last ? "25%" : "0");
    say("page", `${at === 0 || last ? at + 1 : `${at + 1}, ${at + 2}`} of ${pages}`);
    $("turn-back").disabled = at === 0;
    $("turn").disabled = last;
  }

  /** Turn the page. The paper moves while the page turns. */
  function turn(by) {
    if (!book) return;
    if (book.getState() !== "read") return;
    const at = book.getCurrentPageIndex(),
      next = at + by * (at + by > 0 ? 2 : 1);
    if ((by < 0 && at === 0) || (by > 0 && at >= pages - 1)) return;
    if (CALM.matches) {
      by > 0 ? book.turnToNextPage() : book.turnToPrevPage();
      return settle();
    }
    settle(Math.max(0, by > 0 && at === 0 ? 1 : next));
    by > 0 ? book.flipNext() : book.flipPrev();
  }

  /** Print the paper when its stories are new, and let it land the first time. */
  async function print(stories, late, weight) {
    const room = $("book"),
      height = Math.min(720, room.clientHeight - 24),
      width = Math.floor(Math.min(room.clientWidth / 2 - 24, Math.max(height * 0.82, 420))),
      large = width >= 400 && height >= 400,
      key = `${data.asset} ${data.day} ${room.clientWidth} ${large ? height : ""} ${stories.map(one => one.url).join()}`;
    if (key === printed || (book && book.getState() !== "read") || !room.clientWidth) return;
    const me = ++issue,
      same = printed.startsWith(`${data.asset} ${data.day} `),
      again = same ? book?.getCurrentPageIndex() : 0;
    printed = key;
    const patience = new Promise(done => setTimeout(done, 1500));
    await Promise.race([document.fonts.load("600 20px Newsreader").catch(() => {}), patience]);
    if (me !== issue || !room.clientWidth) return;

    const at = same ? room.scrollTop : 0,
      host = make("div", "", "page print");
    book = null;
    room.className = "";
    room.style.setProperty("--w", `${width}px`);
    room.style.setProperty("--h", `${height}px`);
    room.replaceChildren(host);
    const sheets = large && compose(stories, late, weight, host);
    if (!sheets) {
      room.className = `scrolls ${same ? "" : "opens"}`;
      room.replaceChildren(scroll(stories, late, weight));
      room.scrollTop = at;
      return;
    }
    const all = sheets.map((sheet, i) => {
      const page = make("div", "", `page ${i % 2 === 0 ? "right" : i < sheets.length - 1 ? "left" : ""}`);
      page.append(sheet);
      if (i) page.append(make("footer", `${i + 1}`));
      return page;
    });
    pages = all.length;
    const stack = make("div", "", again ? "stack" : "stack lands");
    host.remove();
    room.append(stack);
    book = new St.PageFlip(stack, {
      width,
      height,
      size: "fixed",
      showCover: true,
      usePortrait: false,
      maxShadowOpacity: 0.3,
      flippingTime: TURN,
      startPage: Math.min(again || 0, pages - 1),
    });
    book.on("flip", () => settle());
    book.loadFromHTML(all);
    settle();
  }

  /** Put the paper away. It lands again when the news opens the next time. */
  function close() {
    if (!printed) return;
    issue++;
    printed = "";
    book = null;
    $("book").replaceChildren();
  }

  return { print, turn, close };
})();
