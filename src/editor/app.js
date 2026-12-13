const $ = (s) => document.querySelector(s);
const input = $("#source"),
  run = $("#render"),
  choice = $("#example"),
  msg = $("#message"),
  statusBox = $("#status");
const small = matchMedia("(max-width:720px)");
// The editor also works with the built-in sample if extra examples are unavailable.
const drafts = [input.value];
fetch(new URL("runtime/examples.json", import.meta.url))
  .then((response) => response.json())
  .then((examples) => {
    drafts.push(...examples, "");
    choice.disabled = false;
  })
  .catch(() => {
    choice.hidden = true;
  });
let current = 0,
  worker,
  frame,
  frameReady = false,
  pending,
  serial = 0,
  timer,
  started,
  last = -1,
  busy = false;
const theme = () => document.documentElement.dataset.theme;

function applyTheme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $("#theme").setAttribute("aria-pressed", dark);
  frame?.contentWindow.postMessage({ theme: theme() }, "*");
}
$("#theme").onclick = () => applyTheme(theme() !== "dark");
applyTheme(matchMedia("(prefers-color-scheme:dark)").matches);
$("#about").onclick = () => $("dialog").showModal();

function layout(mode) {
  $("#panes").dataset.mode = mode;
  for (const b of document.querySelectorAll(".modes button"))
    b.setAttribute("aria-pressed", mode === b.dataset.mode);
}
for (const b of document.querySelectorAll(".modes button")) b.onclick = () => layout(b.dataset.mode);

function resize() {
  layout(small.matches ? "source" : "split");
}
small.onchange = resize;
resize();

function state(label, kind, explain) {
  busy = kind === "busy";
  $("#cancel").hidden = !busy;
  statusBox.dataset.kind = kind;
  statusBox.textContent = label;
  msg.textContent = explain;
  run.querySelector("span").textContent = busy ? "Restart" : kind === "error" ? "Retry" : "Preview";
}

function position() {
  const v = input.value.slice(0, input.selectionStart);
  $("#position").textContent = "Ln " + v.split("\n").length + ", Col " + (v.length - v.lastIndexOf("\n"));
}

function update() {
  const lines = input.value.slice(0, 100001).split("\n", 10000);
  const numbers = $("#numbers");
  // Mirror wrapped lines without rebuilding the whole gutter on each keystroke.
  while (numbers.childElementCount > lines.length) numbers.lastElementChild.remove();
  lines.forEach((text, i) => {
    const line = numbers.children[i] || numbers.appendChild(document.createElement("div"));
    if (line.textContent !== (text || " ")) line.textContent = text || " ";
  });
  sizeNumbers();
  numbers.scrollTop = input.scrollTop;
  $("#count").textContent = input.value.length.toLocaleString("en-US") + " characters";
  position();
}
input.onscroll = () => ($("#numbers").scrollTop = input.scrollTop);

function sizeNumbers() {
  $("#numbers").style.width = input.clientWidth + input.offsetLeft + "px";
}
new ResizeObserver(sizeNumbers).observe(input);
input.onselectionchange = position;

function clearResult() {
  frame?.remove();
  frame = null;
  frameReady = false;
  last = -1;
  $("#intro").hidden = false;
}

function stop(label, kind, why) {
  serial++;
  clearTimeout(timer);
  pending = null;
  worker?.terminate();
  worker = null;
  clearResult();
  state(label, kind, why);
}
$("#cancel").onclick = () => stop("Cancelled", "", "Draft preserved. Press Preview to try again.");

function fail() {
  stop("Could not render", "error", "Draft preserved. Try a shorter section or press Retry.");
}

choice.onchange = () => {
  drafts[current] = input.value;
  if (busy) stop("", "", "");
  else clearResult();
  current = choice.selectedIndex;
  input.value = drafts[current];
  input.scrollTop = 0;
  input.scrollLeft = 0;
  input.setSelectionRange(0, 0);
  update();
  state("Ready", "", "Press Preview to render this draft.");
};
input.setSelectionRange(0, 0);
update();

input.oninput = () => {
  if (busy) stop("Edited", "", "Press Preview to render your changes.");
  else
    state(
      "Edited",
      "",
      last === current ? "Preview shows an earlier version." : "Press Preview to render your changes.",
    );
  update();
};

function paint() {
  if (!frameReady || !pending) return;
  // The sandbox has an opaque origin. Only its own window can signal readiness.
  frame.contentWindow.postMessage({ ...pending, keep: last === current, theme: theme() }, "*");
  pending = null;
}

addEventListener("message", (e) => {
  if (!frame || e.source !== frame.contentWindow || e.origin !== "null" || !e.data) return;
  if (e.data.ready) {
    frameReady = true;
    paint();
    return;
  }
  if (e.data.fail === serial) {
    fail();
    return;
  }
  if (!busy || e.data.done !== serial) return;
  clearTimeout(timer);
  last = current;
  frame.hidden = false;
  $("#intro").hidden = true;
  state(
    "Up to date",
    "ok",
    "Rendered in " +
      Math.round(performance.now() - started) +
      " ms" +
      (e.data.links ? " · Links and images are inactive." : " · On this device") +
      (e.data.plain ? " · " + e.data.plain + (e.data.plain === 1 ? " formula" : " formulas") + " shown as TeX." : ""),
  );
});

function preview() {
  if (busy) stop("", "", "");
  if (small.matches) layout("result");
  else if ($("#panes").dataset.mode === "source") layout("split");
  const id = ++serial,
    text = input.value;
  if (!text.trim() || text.length > 100000 || text.split("\n").length > 10000) {
    clearResult();
    state(
      "Check draft",
      "error",
      !text.trim()
        ? "Add some Markdown before previewing."
        : "Limit the draft to 100,000 characters and 10,000 lines.",
    );
    return;
  }
  started = performance.now();
  state(
    worker ? "Rendering" : "Starting renderer",
    "busy",
    "Working locally. You can cancel and keep editing.",
  );
  timer = setTimeout(() => {
    if (serial === id) fail();
  }, 30000);
  try {
    if (!worker) {
      worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
      worker.onerror = (e) => {
        if (e.target === worker) fail();
      };
      worker.onmessage = ({ data }) => {
        if (data.id !== serial) return;
        if (data.error) {
          fail();
          return;
        }
        pending = data;
        paint();
      };
    }
    worker.postMessage({ id, text });
    if (!frame) {
      frame = document.createElement("iframe");
      frame.setAttribute("sandbox", "allow-scripts");
      frame.title = "Rendered article";
      frame.hidden = true;
      const viewport = $("#viewport");
      frame.src = viewport.dataset.src;
      viewport.append(frame);
    }
  } catch {
    fail();
  }
}

run.disabled = false;
run.onclick = preview;
input.onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    preview();
  }
};
