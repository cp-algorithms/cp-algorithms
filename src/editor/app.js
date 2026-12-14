const $ = (s) => document.querySelector(s);
const input = $("#source"),
  choice = $("#example"),
  statusBox = $("#status");
const small = matchMedia("(max-width:720px)");
// The editor also works with the built-in sample if extra examples are unavailable.
const drafts = [input.value];
const rendered = new Map();
const samples = fetch(new URL("runtime/examples.json", import.meta.url))
  .then((response) => response.json())
  .then(({ examples, source, html, rendered: previews = [] }) => {
    drafts.push(...examples, "");
    rendered.set(source, html);
    examples.forEach((text, i) => rendered.set(text, previews[i]));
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
const theme = () => document.body.dataset.mdColorScheme === "slate" ? "dark" : "light";
new MutationObserver(() => {
  frame?.contentWindow.postMessage({ theme: theme() }, "*");
}).observe(document.body, { attributes: true, attributeFilter: ["data-md-color-scheme"] });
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
  $("#print-draft").disabled = true;
  $("#cancel").hidden = !busy;
  $("#retry").hidden = kind !== "error" && kind !== "cancelled";
  statusBox.dataset.kind = kind;
  statusBox.textContent = label;
}

function position() {
  const v = input.value.slice(0, input.selectionStart);
  $("#position").textContent = "Ln " + v.split("\n").length + ", Col " + (v.length - v.lastIndexOf("\n"));
}

// Color text ranges without inserting spans that change where lines wrap.
function tokens(patterns) {
  const alternatives = Object.entries(patterns).map(([name, re]) => "(?<" + name + ">" + re.source + ")");
  return new RegExp(alternatives.join("|"), "g");
}

const prose = tokens({
  comment: /<!--.*?(?:-->|$)/,
  math: /\$\$[^$]+\$\$|\$[^$]+\$/,
  literal: /`[^`]+`/,
  tag: /<\/?[a-zA-Z][\w-]*(?:\s[^<>]*)?\/?>/,
  heading: /\*\*[^*]+\*\*|!?\[[^\[\]]*\]\([^)]*\)/,
  keyword: /^\s*(?:[-+*]|\d+[.)]|>)(?=\s)/,
});
const metadata = tokens({ attribute: /^[\w-]+(?=:)/, literal: /\[[^\]]*\]/ });
const html = tokens({
  literal: /"[^"]*"|'[^']*'/,
  attribute: /\b[\w:-]+(?=\s*=)/,
  tag: /<\/?[\w-]+|\/?>/,
});
const common = {
  literal: /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/,
  number: /\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)?)\b/,
  call: /\b[a-zA-Z_]\w*(?=\s*\()/,
};
const code = tokens({
  comment: /\/\/.*|\/\*.*?(?:\*\/|$)/,
  keyword: /\b(?:int|long|short|char|bool|double|float|void|auto|const|static|unsigned|return|if|else|for|while|do|break|continue|struct|class|true|false|template|typename|using|namespace|public|private|new|null|boolean|final|import)\b/,
  ...common,
});
const python = tokens({
  comment: /#.*/,
  keyword: /\b(?:def|return|if|elif|else|for|while|break|continue|class|in|and|or|not|is|import|from|as|lambda|yield|True|False|None)\b/,
  ...common,
});

if (CSS.highlights) {
  for (const name of ["keyword", "number", "literal", "math", "heading", "tag", "attribute", "comment", "call"])
    CSS.highlights.set(name, new Highlight());
}

function clearTokens(line) {
  for (const [color, range] of line.tokens || []) color.delete(range);
  line.tokens = [];
}

function colorTokens(line, text, pattern, offset = 0) {
  for (const { index, groups } of text.matchAll(pattern)) {
    const name = Object.keys(groups).find(key => groups[key] !== undefined);
    const word = groups[name], start = offset + index;
    if (pattern === prose && name === "tag") {
      colorTokens(line, word, html, start);
      continue;
    }
    const range = new StaticRange({
      startContainer: line.firstChild, startOffset: start,
      endContainer: line.firstChild, endOffset: start + word.length,
    });
    const color = CSS.highlights.get(name);
    color.add(range);
    line.tokens.push([color, range]);
  }
}

function highlight(line, text, block) {
  const trimmed = text.trim();
  const fence = trimmed.match(/^`{3,}|^~{3,}|^\$\$/)?.[0];
  let next = block;
  if (block === "---") {
    if (trimmed === "---") next = "";
  } else if (block === "$$") {
    if (trimmed.endsWith("$$")) next = "";
  } else if (block) {
    if (fence && trimmed === fence && block.startsWith(fence)) next = "";
  } else if (fence === "$$") {
    if (!trimmed.slice(2).includes("$$")) next = "$$";
  } else if (!line.previousElementSibling && trimmed === "---") next = "---";
  else if (fence) {
    // Include the language in the cache key so editing the fence recolors its body.
    next = fence + (trimmed.slice(fence.length).match(/^[{.\s]*([\w+]+)/)?.[1] || "");
  }
  if (line.textContent === text && line.dataset.block === block) return next;
  line.dataset.block = block;
  clearTokens(line);
  line.textContent = text;
  line.className = "";
  if (block === "$$" || (!block && fence === "$$")) line.className = "math";
  else if (trimmed === "---" || fence || (!block && /^\s*(?:#{1,6}|!!!|\?\?\?\+?|===)\s/.test(text)))
    line.className = "heading";
  else if (CSS.highlights) {
    if (block === "---") colorTokens(line, text, metadata);
    else if (!block || block.endsWith("html")) colorTokens(line, text, prose);
    else colorTokens(line, text, /(?:py|python)$/.test(block) ? python : code);
  }
  return next;
}

function update() {
  const lines = input.value.slice(0, 100001).split("\n", 10000);
  const numbers = $("#numbers");
  // Mirror wrapped lines without rebuilding the whole gutter on each keystroke.
  while (numbers.childElementCount > lines.length) {
    clearTokens(numbers.lastElementChild);
    numbers.lastElementChild.remove();
  }
  let block = "";
  lines.forEach((text, i) => {
    const line = numbers.children[i] || numbers.appendChild(document.createElement("div"));
    block = highlight(line, text, block);
  });
  sizeNumbers();
  headings = [...numbers.children].filter((line) => /^#{1,6}\s/.test(line.textContent));
  position();
}

function sizeNumbers() {
  const numbers = $("#numbers");
  // Subtract the scrollbar, preserving fractional pane widths for line wrapping.
  numbers.style.right = input.offsetWidth - input.clientWidth + "px";
  // Fall back to native text if the mirror is truncated or wraps differently.
  input.classList.toggle("highlighted", !!CSS.highlights && input.value.length <= 100000 &&
    numbers.childElementCount === input.value.split("\n").length &&
    numbers.scrollHeight === input.scrollHeight);
  numbers.scrollTop = input.scrollTop;
}
input.oncompositionstart = () => input.classList.add("composing");
input.oncompositionend = () => input.classList.remove("composing");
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
  if (fromSource) {
    // A resize and a source scroll can request the same jump. A duplicate
    // message may land after the reader has already scrolled back.
    if (target === reader.top) return;
    reader.top = target;
    frame.contentWindow.postMessage({ scroll: target }, "*");
  } else {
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

function printDraft() {
  if ($("#print-draft").disabled) return;
  if ($("#panes").dataset.mode === "source") layout("result");
  frame.contentWindow.postMessage({ print: serial }, "*");
}
$("#print-draft").onclick = printDraft;
addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p") {
    event.preventDefault();
    if (!event.repeat) printDraft();
  }
});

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
  if (e.data.printShortcut) return printDraft();
  if (e.data.printable === serial) {
    $("#print-draft").disabled = false;
    return;
  }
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
  if (busy && e.data.shown === serial) {
    // The rest of the formulas render in place.
    frame.hidden = false;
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
  // Warm Python and the code lexer only after the built-in sample is visible.
  if (!worker) convert(serial, input.value);
});

async function preview() {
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
  if (!frame) {
    frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts allow-modals");
    frame.title = "Rendered article";
    frame.hidden = true;
    const viewport = $("#viewport");
    frame.src = viewport.dataset.src;
    viewport.append(frame);
  }
  if (id === 1) await samples;
  if (serial !== id) return;
  // Selecting a sample must not wait for Python or overwrite an edited draft.
  const html = rendered.get(text);
  if (html) {
    pending = { id, html };
    paint();
    return;
  }
  convert(id, text);
}

function convert(id, text) {
  try {
    if (!worker) {
      worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
      worker.onerror = (e) => {
        if (e.target !== worker) return;
        if (busy || serial === id) fail();
        else {
          worker.terminate();
          worker = null;
        }
      };
      worker.onmessage = ({ data }) => {
        if (data.id !== serial) return;
        if (data.error) {
          fail();
          return;
        }
        if (!busy) return;
        pending = data;
        paint();
      };
    }
    worker.postMessage({ id, text });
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
