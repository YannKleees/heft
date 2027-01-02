/* The settings: how Heft looks and what it shows first. They stay in this browser. */

const NIGHT = matchMedia("(prefers-color-scheme: dark)");

/** What can be set, the first value is the standard. */
const CHOICES = {
  look: ["light", "dark", "auto"],
  moves: ["green", "red", "safe"],
  chart: ["blocks", "candles", "line"],
  span: ["0", "5", "21"],
};
const settings = Object.fromEntries(
  Object.entries(CHOICES).map(([name, values]) => [name, values.includes(memory.get(name)) ? memory.get(name) : values[0]]),
);

/** Put the colors on the page. */
function dress() {
  const look = settings.look === "auto" ? (NIGHT.matches ? "dark" : "light") : settings.look;
  Object.assign(document.documentElement.dataset, { look, moves: settings.moves });
  document.querySelectorAll('img[src^="logo.svg"]').forEach(one => (one.src = look === "dark" ? "logo.svg#dark" : "logo.svg"));
}

/** Show the choices, and what they do to the chart of the stock on screen. */
function drawSettings() {
  Object.keys(CHOICES).forEach(name =>
    $(`set-${name}`)
      .querySelectorAll("button")
      .forEach(one => (one.ariaPressed = one.value === settings[name])),
  );
  if (location.hash !== "#settings" || !data) return;
  say("title", "Settings");
  if ($("first").length !== Object.keys(names).length + 1)
    $("first").replaceChildren(new Option("Last one viewed", ""), ...Object.entries(names).map(([asset, name]) => new Option(name, asset)));
  $("first").value = memory.get("first") ?? "";
  say("first-name", names[$("first").value] ?? "Last one viewed");
  say("sample-name", `${data.name}, ${label(data.day)}`);
  const [time, move] = data.tick ?? [data.at, data.gap];
  drawChart($("sample"), data, outlook(data, +new Date(time), move), null, false);
  say("saved-at", data.exported ? moment(data.exported) : "Live");
  say("zone", Intl.DateTimeFormat().resolvedOptions().timeZone.replace("_", " "));
}

Object.keys(CHOICES).forEach(name =>
  $(`set-${name}`)
    .querySelectorAll("button")
    .forEach(one => {
      one.onclick = () => {
        settings[name] = one.value;
        memory.set(name, one.value);
        dress();
        if (data) paint();
        drawSettings();
      };
    }),
);
$("first").onchange = () => {
  memory.set("first", $("first").value);
  drawSettings();
};
$("forget").onclick = () => {
  if ($("forget").textContent === "Delete") {
    $("forget").textContent = "Tap again to delete";
    return setTimeout(() => ($("forget").textContent = "Delete"), 4000);
  }
  $("forget").textContent = "Delete";
  memory.clear();
  shares = {};
  amount = 500;
  $("amount").onblur();
  Object.entries(CHOICES).forEach(([name, values]) => (settings[name] = values[0]));
  dress();
  paint();
  drawSettings();
};
NIGHT.onchange = dress;
new ResizeObserver(drawSettings).observe($("sample"));
dress();
drawSettings();
