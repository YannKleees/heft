/* The news as a newspaper: a folded paper that opens, with pages to turn. The page turning comes from page-flip. */

const paper = (() => {
  const CALM = matchMedia("(prefers-reduced-motion: reduce)"),
    TURN = 900;
  let book = null,
    printed = "",
    pages = 0,
    issue = 0,
    opening = 0,
    wide = false;

  /** Make a link or button that the library does not take for a turn of the page. */
  function press(node) {
    node.onmousedown = node.ontouchstart = event => event.stopPropagation();
    return node;
  }

  /** Name the publisher. The archive names a topic for some stories, then the site says more. */
  const publisher = story =>
    story.source === "AI Industry" ? new URL(story.url).hostname.replace(/^www\./, "") : story.source;

  /** Link a headline to its article. */
  function headline(story, tag = "h3") {
    const title = make(tag),
      link = press(make("a", story.title));
    Object.assign(link, { href: story.url, target: "_blank", rel: "noopener noreferrer", draggable: false });
    title.append(link);
    return title;
  }

  /** Print one story. The first on a page is larger and shows what the price did. */
  function article(story, first, fresh) {
    const box = make("article", "", first ? "first" : ""),
      sounds = story.tone > 0.1 ? "good" : story.tone < -0.1 ? "bad" : "neutral";
    box.append(make("p", `${fresh ? "New. " : ""}${publisher(story)}, ${moment(story.time)}`, "by"), headline(story));
    if (first) box.insertAdjacentHTML("beforeend", trace(data.price, +new Date(story.time)));
    box.append(
      make("p", `Sounds ${sounds}.${story.move === null ? "" : ` Price ${signed(story.move)} half an hour later.`}`),
    );
    const read = press(make("a", `Read at ${publisher(story)}`, "read"));
    Object.assign(read, { href: story.url, target: "_blank", rel: "noopener noreferrer", draggable: false });
    const show = press(make("button", "Show in chart"));
    show.onclick = () => {
      picked = story;
      location.hash = "";
      paint();
    };
    const row = make("p", "", "links");
    row.append(read, ...(first ? [show] : []));
    box.append(row);
    return box;
  }

  /** Print the front page: the title, the price and what is inside. */
  function front(stories) {
    const page = make("div", "", "sheet front"),
      list = make("ul");
    stories.slice(0, 4).forEach(story => {
      const line = make("li");
      line.append(headline(story));
      list.append(line);
    });
    page.innerHTML = `<header><img src="logo.svg" alt="" width="40" height="40"><b>The Morning Heft</b></header>`;
    const line = make("p", "", "dateline"),
      move = data.tick?.[1] ?? data.result ?? data.gap;
    line.append(make("span", date(data.day)), make("span", `${data.name} edition`), make("span", price(data, move)));
    page.append(line, make("h2", $("verdict").textContent));
    page.insertAdjacentHTML("beforeend", trace(data.price, null, 26));
    page.append(make("p", stories.length ? "Inside" : `No headlines about ${data.name} since the last close.`), list);
    return page;
  }

  /** Print a page with the other markets, like the price lists of old newspapers. */
  function lists() {
    const page = make("div", "", "sheet lists"),
      list = make("ul");
    Object.entries(data.others).forEach(([name, values]) => {
      if (!values.length) return;
      const line = make("li", name);
      line.append(make("span", signed(values.at(-1))));
      list.append(line);
    });
    page.append(make("h2", "Other markets"), make("p", "Since the last close"), list);
    return page;
  }

  /** Print the back page: the calendar and how to read the news. */
  function back(weight) {
    const page = make("div", "", "sheet back"),
      list = make("ul");
    data.events.forEach(one => {
      const line = make("li", one.title);
      line.append(make("span", clock(one.time)));
      list.append(line);
    });
    page.append(make("h2", "US data today"), data.events.length ? list : make("p", "Nothing is scheduled."));
    page.append(make("h2", "How to read this paper"), make("p", weight));
    page.append(
      make(
        "p",
        "A language model judges how a headline sounds. The small chart shows the price around the story: black before it, pink after it. Every headline opens the original article.",
      ),
    );
    page.insertAdjacentHTML("beforeend", `<img src="logo.svg" alt="" width="72" height="72">`);
    return page;
  }

  /** Fill pages with stories: a large one on top, smaller ones in columns below until the page is full. */
  function fill(stories, late, host, count) {
    const sheets = [];
    let columns = [];
    for (const story of stories) {
      const box = article(story, false, late.includes(story)),
        fits = columns.some(column => {
          column.append(box);
          return box.offsetTop + box.offsetHeight <= host.clientHeight;
        });
      if (fits) continue;
      const sheet = make("div", "", "sheet"),
        body = make("div", "", "body");
      columns = Array.from({ length: count }, () => make("div"));
      box.remove();
      body.append(...columns);
      sheet.append(article(story, true, late.includes(story)), body);
      host.append(sheet);
      sheets.push(sheet);
    }
    return sheets;
  }

  /** Move the closed paper to the middle and say which page is open. */
  function settle(at = book.getCurrentPageIndex()) {
    const last = at >= pages - 1;
    $("book").style.setProperty("--shift", !wide ? "0" : at === 0 ? "-25%" : last ? "25%" : "0");
    const spread = wide && at > 0 && !last;
    say(
      "page",
      at === 0 ? "Front page" : last ? "Back page" : `${spread ? `${at + 1} and ${at + 2}` : at + 1} of ${pages}`,
    );
    $("turn-back").disabled = at === 0;
    $("turn").disabled = last;
  }

  /** Turn the page. The paper moves while the page turns. */
  function turn(by) {
    if (!book) return;
    clearTimeout(opening);
    if (book.getState() !== "read") return;
    const at = book.getCurrentPageIndex(),
      next = at + by * (wide && at + by > 0 ? 2 : 1);
    if ((by < 0 && at === 0) || (by > 0 && at >= pages - 1)) return;
    if (CALM.matches) {
      by > 0 ? book.turnToNextPage() : book.turnToPrevPage();
      return settle();
    }
    if (wide) settle(Math.max(0, by > 0 && at === 0 ? 1 : next));
    by > 0 ? book.flipNext() : book.flipPrev();
  }

  /** Print the paper when its stories are new, and let it land and open the first time. */
  async function print(stories, late, weight) {
    const room = $("book"),
      key = `${data.asset} ${data.day} ${room.clientWidth} ${room.clientHeight} ${stories.map(one => one.url).join()}`;
    if (key === printed || (book && book.getState() !== "read")) return;
    const me = ++issue,
      again = printed.startsWith(`${data.asset} ${data.day} `) ? book?.getCurrentPageIndex() : 0;
    printed = key;
    clearTimeout(opening);
    const patience = new Promise(done => setTimeout(done, 1500));
    await Promise.race([document.fonts.load("600 20px Newsreader").catch(() => {}), patience]);
    if (me !== issue || !room.clientWidth) return;

    wide = room.clientWidth >= 720;
    const height = Math.min(720, room.clientHeight - 24),
      width = Math.floor(Math.min(wide ? room.clientWidth / 2 - 24 : room.clientWidth - 24, height * 0.82));
    room.style.setProperty("--w", `${width}px`);
    room.style.setProperty("--h", `${height}px`);
    book = null;
    const host = make("div", "", "page print");
    room.replaceChildren(host);
    const inner = fill(stories, late, host, wide ? 2 : 1);
    if (inner.length % 2 || !inner.length) inner.push(lists());
    if (inner.length % 2) inner.unshift(blank());
    const all = [front(stories), ...inner, back(weight)].map(sheet => {
      const page = make("div", "", "page");
      page.append(sheet);
      return page;
    });
    all.forEach((page, i) => {
      page.classList.add(i === 0 ? "cover" : i % 2 ? "left" : "right");
      if (i && i < all.length - 1) page.append(make("footer", `${i + 1}`));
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
      usePortrait: true,
      maxShadowOpacity: 0.3,
      flippingTime: TURN,
      startPage: Math.min(again || 0, pages - 1),
    });
    book.on("flip", () => settle());
    book.loadFromHTML(all);
    settle();
    if (!again && wide && !CALM.matches) opening = setTimeout(() => turn(1), 1300);
  }

  /** Print the page for a paper without stories. */
  function blank() {
    const page = make("div", "", "sheet blank");
    page.append(make("h2", "No news is news, too"), make("p", `Nobody wrote about ${data.name} since the last close.`));
    return page;
  }

  /** Put the paper away. It lands again when the news opens the next time. */
  function close() {
    if (!printed) return;
    clearTimeout(opening);
    issue++;
    printed = "";
    book = null;
    $("book").replaceChildren();
  }

  return { print, turn, close };
})();
