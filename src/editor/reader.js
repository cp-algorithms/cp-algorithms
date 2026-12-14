// The sandbox makes self.origin opaque. location.origin still identifies the reader URL.
const post = (data) => parent.postMessage(data, location.origin);
window.MathJax = {
  startup: {
    typeset: false,
    pageReady() {
      post({ ready: true });
      return Promise.resolve();
    },
  },
  tex: {
    inlineMath: [["$", "$"]],
    packages: ["base", "ams", "newcommand", "noundefined"],
    maxBuffer: 4096,
    maxMacros: 1000,
  },
  svg: { fontCache: "none" },
  options: { enableMenu: false },
};

const article = document.querySelector("article");
// In PR previews the reader document and the static assets can have different roots.
const assets = new URL("../", document.currentScript.src);
const purify = window.DOMPurify;
const allowed =
  "h1 h2 h3 h4 h5 h6 p span div b i u em strong sup sub s code pre blockquote a img ul ol li dl dt dd hr br table thead tbody tfoot tr th td summary details label kbd del mark ins samp var abbr figure figcaption center tt".split(
    " ",
  );

// Some articles specify a pixel width in CSS. Keep the width without accepting draft styles.
purify.addHook("beforeSanitizeAttributes", (node) => {
  if (node.nodeName === "IMG" && /^\d+px$/.test(node.style.width))
    node.setAttribute("width", node.style.width);
});

function prepare(html) {
  const doc = purify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: allowed,
    ALLOWED_ATTR: ["class", "alt", "src", "width", "height", "title", "open", "colspan", "rowspan", "start"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
  for (const img of doc.querySelectorAll("img")) {
    const src = img.getAttribute("src") || "";
    if (/^https:\/\//i.test(src)) continue;
    const path = articleImages.get(src.replace(/^(?:\.\.?\/|\/)/, ""));
    if (path) {
      img.src = new URL(path, assets).href;
      continue;
    }
    const note = document.createElement("span");
    note.className = "placeholder";
    note.textContent = "Image unavailable · " + (img.alt || src || "missing source");
    img.replaceWith(note);
  }
  for (const a of doc.querySelectorAll("a")) {
    a.title = "Links are inactive in local previews";
  }
  for (const figure of doc.querySelectorAll("figure")) {
    if (figure.querySelector("img, .placeholder") || [...figure.childNodes].some(
      (node) => node.nodeName !== "FIGCAPTION" && node.textContent.trim(),
    )) continue;
    const note = document.createElement("span");
    note.className = "placeholder";
    note.textContent = "Figure hidden in this preview";
    figure.prepend(note);
  }
  activateTabs(doc);
  addCopyButtons(doc);
  return doc;
}

function activateTabs(doc) {
  let k = 0;
  for (const group of doc.querySelectorAll("div.tabbed-set")) {
    const bar = group.querySelector(":scope > .tabbed-labels");
    const panels = [...group.querySelectorAll(":scope > .tabbed-content > .tabbed-block")];
    if (!bar || !panels.length || panels.length !== bar.children.length) continue;
    bar.setAttribute("role", "tablist");
    bar.setAttribute("aria-label", "Alternatives");
    const choose = (i) =>
      buttons.forEach((b, j) => {
        b.tabIndex = j === i ? 0 : -1;
        b.setAttribute("aria-selected", String(j === i));
        panels[j].hidden = i !== j;
      });
    const buttons = [...bar.children].map((label, i) => {
      const btn = document.createElement("button"),
        n = ++k;
      btn.textContent = label.textContent;
      btn.id = "tab" + n;
      panels[i].id = "panel" + n;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-controls", panels[i].id);
      panels[i].setAttribute("role", "tabpanel");
      panels[i].setAttribute("aria-labelledby", btn.id);
      btn.onclick = () => choose(i);
      btn.onkeydown = (e) => {
        const j = {
          ArrowLeft: (i + panels.length - 1) % panels.length,
          ArrowRight: (i + 1) % panels.length,
          Home: 0,
          End: panels.length - 1,
        }[e.key];
        if (j !== undefined) {
          e.preventDefault();
          choose(j);
          buttons[j].focus();
        }
      };
      label.replaceWith(btn);
      return btn;
    });
    choose(0);
  }
}

function addCopyButtons(doc) {
  for (const pre of doc.querySelectorAll("pre")) {
    const box = document.createElement("div");
    box.className = "codebox";
    const b = document.createElement("button");
    b.className = "md-code__button";
    b.dataset.mdType = "copy";
    b.title = "Copy code";
    b.setAttribute("aria-label", "Copy code");
    pre.replaceWith(box);
    const nav = document.createElement("div");
    nav.className = "md-code__nav";
    nav.append(b);
    box.append(pre, nav);
    b.onclick = () => {
      const s = getSelection();
      s.removeAllRanges();
      s.selectAllChildren(pre.querySelector("code") || pre);
      try {
        if (!document.execCommand("copy")) throw Error();
        s.removeAllRanges();
        b.textContent = "Copied";
      } catch {
        b.textContent = "Ctrl+C";
      }
      setTimeout(() => (b.textContent = ""), 1800);
    };
  }
}

let active, ignoreTop, dark = false;
function palette(slate) {
  document.body.dataset.mdColorScheme = slate ? "slate" : "cpalgo";
  document.body.dataset.mdColorPrimary = slate ? "indigo" : "deep-purple";
}
// Print collapsed blocks expanded, then restore what the reader had open.
let expanded = [];
addEventListener("beforeprint", () => {
  palette(false);
  expanded = [...document.querySelectorAll("details:not([open])")];
  for (const node of expanded) node.open = true;
});
addEventListener("afterprint", () => {
  palette(dark);
  for (const node of expanded) node.open = false;
  expanded = [];
});

addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p") {
    event.preventDefault();
    if (!event.repeat) post({ printShortcut: true });
  }
});

function measure() {
  const max = document.documentElement.scrollHeight - innerHeight;
  const headings = [...article.querySelectorAll("h1,h2,h3,h4,h5,h6")].map(
    (node) => node.getBoundingClientRect().top + scrollY,
  );
  post({ reader: { max, headings } });
}
new ResizeObserver(measure).observe(article);
addEventListener("scroll", () => {
  if (scrollY !== ignoreTop) post({ top: scrollY });
  ignoreTop = undefined;
});

// Typeset in document order, stopping before the next wrapper once `stop`
// formulas are done. Returns where to resume. `state` carries the count
// across calls, so a split run renders exactly the same formulas.
const FIRST = 50;
async function typeset(blocks, id, state, stop = Infinity) {
  // Yield between batches. A slow frame must not change which formulas render.
  for (const [i, block] of blocks.entries()) {
    if (state.count >= stop) return i;
    if (state.count >= 1000) break;
    const formula = block.textContent.trim();
    // Adjacent display equations can share an arithmatex wrapper.
    const parts = MathJax.startup.document.inputJax[0].findMath([formula]);
    const output = document.createDocumentFragment();
    let end = 0;
    try {
      for (const part of parts) {
        if (++state.count > 1000 || part.math.length > 4000) break;
        if (state.count % 20 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
        if (active !== id) return;
        const math = MathJax.tex2svg(part.math, { display: part.display });
        if (math.querySelector("[data-mml-node=merror],a,image,foreignObject,[data-mjx-error]")) break;
        output.append(formula.slice(end, part.start.n), math);
        end = part.end.n;
      }
      if (end === formula.length && parts.length) {
        block.tex = formula;
        block.replaceChildren(output);
      }
    } catch {
      block.textContent = formula;
    }
  }
  return blocks.length;
}

addEventListener("message", async ({ source, origin, data }) => {
  if (self === parent || source !== parent || origin !== location.origin || !data || typeof data !== "object")
    return;
  if (data.scroll !== undefined) {
    scrollTo(0, data.scroll);
    ignoreTop = scrollY;
    return;
  }
  if (data.cancel) {
    active = null;
    return;
  }
  if (data.print !== undefined) {
    if (data.print === active) window.print();
    return;
  }
  dark = data.theme === "dark";
  palette(dark);
  if (!("html" in data)) return;
  active = data.id;
  try {
    const doc = prepare(data.html);
    // A macro in one formula can affect later ones. Reuse only a complete,
    // unchanged sequence from the same draft, including the display modes.
    const selector = "span.arithmatex,div.arithmatex";
    const blocks = [...doc.querySelectorAll(selector)];
    const old = article.querySelectorAll(selector);
    const reuse = data.keep && old.length === blocks.length && blocks.every((block, i) =>
      !block.childElementCount && block.tagName === old[i].tagName && block.textContent.trim() === old[i].tex);
    // A new article appears once its first formulas are ready, and the rest
    // render in place. An edit keeps the old view until everything is ready.
    const state = { count: 0 };
    let next = blocks.length;
    if (!reuse) {
      MathJax.texReset();
      next = await typeset(blocks, data.id, state, data.keep ? Infinity : FIRST);
    }
    if (active !== data.id) return;
    const y = data.keep ? scrollY : 0;
    if (reuse) {
      blocks.forEach((block, i) => {
        block.tex = old[i].tex;
        block.replaceChildren(...old[i].childNodes);
      });
    }
    article.replaceChildren(doc);
    scrollTo(0, y);
    ignoreTop = scrollY;
    post({ shown: data.id });
    if (next < blocks.length) {
      await typeset(blocks.slice(next), data.id, state);
      if (active !== data.id) return;
    }
    post({
      done: data.id,
      plain: [...article.querySelectorAll(".arithmatex")].filter((n) => !n.querySelector("mjx-container"))
        .length,
    });
    measure();
    // Give diagrams time to load without letting a remote image block printing.
    const images = Array.from(document.images, (image) => image.decode());
    if (images.length) {
      await Promise.race([
        Promise.allSettled(images),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
    }
    if (active === data.id) post({ printable: data.id });
  } catch {
    post({ fail: data.id });
  }
});
