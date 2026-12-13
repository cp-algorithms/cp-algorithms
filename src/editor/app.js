const $ = (s) => document.querySelector(s);
const input = $("#source"),
  choice = $("#example"),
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
  debounce,
  last = -1,
  busy = false;
const theme = () => document.documentElement.dataset.theme;

function applyTheme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.body.dataset.mdColorScheme = dark ? "slate" : "cpalgo";
  $("#theme").setAttribute("aria-pressed", dark);
  frame?.contentWindow.postMessage({ theme: theme() }, "*");
}
$("#theme").onclick = () => applyTheme(theme() !== "dark");
applyTheme(matchMedia("(prefers-color-scheme:dark)").matches);
$("#about").onclick = () => $("dialog").showModal();

function layout(mode) {
  $("#panes").dataset.mode = mode;
  $("#sync").disabled = mode !== "split";
  for (const b of document.querySelectorAll(".modes button"))
    b.setAttribute("aria-pressed", mode === b.dataset.mode);
}
for (const b of document.querySelectorAll(".modes button")) b.onclick = () => {
  layout(b.dataset.mode);
  if (b.dataset.mode !== "source" && debounce) preview();
};

function resize() {
  layout(small.matches ? "source" : "split");
}
small.onchange = resize;
resize();

function state(label, kind = "") {
  busy = kind === "busy";
  $("#cancel").hidden = !busy;
  $("#retry").hidden = kind !== "error" && kind !== "cancelled";
  statusBox.dataset.kind = kind;
  statusBox.textContent = label;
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
  headings = [...numbers.children].filter((line) => /^#{1,6}\s/.test(line.textContent));
  numbers.scrollTop = input.scrollTop;
  position();
}

function sizeNumbers() {
  $("#numbers").style.width = input.clientWidth + input.offsetLeft + "px";
}
new ResizeObserver(sizeNumbers).observe(input);
input.onselectionchange = position;

// Use the tops of matching sections as anchors. Interpolate within a section
// and fall back to proportional scrolling if the heading counts differ.
let reader, ignoreTop, headings;
function sync(fromSource) {
  if (!reader || !$("#sync").checked || $("#sync").disabled || last !== current) return;
  const max = input.scrollHeight - input.clientHeight;
  if (max <= 0 || reader.max <= 0) return;
  const points = [[0, 0]];
  if (headings.length === reader.headings.length) {
    headings.forEach((line, i) => {
      const x = line.offsetTop, y = reader.headings[i];
      if (x > points.at(-1)[0] && y > points.at(-1)[1] && x < max && y < reader.max)
        points.push([x, y]);
    });
  }
  points.push([max, reader.max]);
  const axis = fromSource ? 0 : 1;
  const top = fromSource ? input.scrollTop : reader.top;
  const i = points.findIndex((p, i) => i > 0 && p[axis] >= top);
  if (i < 1) return;
  const a = points[i - 1], b = points[i];
  const fraction = (top - a[axis]) / (b[axis] - a[axis]);
  const target = a[1 - axis] + fraction * (b[1 - axis] - a[1 - axis]);
  if (fromSource) frame.contentWindow.postMessage({ scroll: target }, "*");
  else {
    input.scrollTop = target;
    ignoreTop = input.scrollTop;
  }
}

input.onscroll = () => {
  $("#numbers").scrollTop = input.scrollTop;
  if (ignoreTop !== input.scrollTop) sync(true);
  ignoreTop = undefined;
};
$("#sync").onchange = () => sync(true);

function invalidate() {
  serial++;
  clearTimeout(debounce);
  debounce = null;
  clearTimeout(timer);
  pending = null;
  if (busy && frameReady) frame.contentWindow.postMessage({ cancel: true }, "*");
}

function stop(label, kind) {
  invalidate();
  worker?.terminate();
  worker = null;
  frame?.remove();
  frame = null;
  frameReady = false;
  reader = null;
  last = -1;
  state(label, kind);
}

$("#cancel").onclick = () => stop("Preview cancelled", "cancelled");
$("#retry").onclick = preview;

function fail() {
  stop("Preview failed. Your draft is still here.", "error");
}

choice.onchange = () => {
  drafts[current] = input.value;
  current = choice.selectedIndex;
  if (frame) frame.hidden = true;
  last = -1;
  reader = null;
  input.value = drafts[current];
  input.scrollTop = 0;
  input.scrollLeft = 0;
  input.setSelectionRange(0, 0);
  update();
  preview();
};

input.oninput = () => {
  invalidate();
  update();
  state("Editing");
  debounce = setTimeout(preview, 450);
};

function paint() {
  if (!frameReady || !pending) return;
  // The sandbox has an opaque origin. Only its own window can signal readiness.
  frame.contentWindow.postMessage({ ...pending, keep: last === current, theme: theme() }, "*");
  pending = null;
}

addEventListener("message", (e) => {
  if (!frame || e.source !== frame.contentWindow || e.origin !== "null" || !e.data) return;
  if (e.data.reader) {
    reader = e.data.reader;
    sync(true);
    return;
  }
  if (reader && e.data.top !== undefined) {
    reader.top = e.data.top;
    sync(false);
    return;
  }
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

  const n = e.data.plain;
  state(n ? n + (n === 1 ? " formula" : " formulas") + " shown as TeX" : "Local draft · Copy before leaving", "ok");
});

function preview() {
  invalidate();
  const id = serial, text = input.value;
  if (!text.trim() || text.length > 100000 || text.split("\n").length > 10000) {
    if (frame) frame.hidden = true;
    last = -1;
    state(text.trim() ? "Limit the draft to 100,000 characters and 10,000 lines." : "Start typing to preview");
    return;
  }
  state(worker ? "Updating preview…" : "Loading preview…", "busy");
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

input.onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    layout(small.matches ? "result" : "split");
    if (!busy) preview();
  }
};
update();
preview();
