// This frame has an opaque origin. Only accept drafts from the hosting site.
const post = (data) => parent.postMessage(data, location.origin);
window.MathJax = {
  startup: {
    typeset: false,
    pageReady() {
      post({ ready: true });
      return Promise.resolve();
    },
  },
  tex: { packages: ["base", "ams", "newcommand", "noundefined"], maxBuffer: 4096, maxMacros: 1000 },
  svg: { fontCache: "none" },
  options: { enableMenu: false },
};

const article = document.querySelector("article");
const purify = window.DOMPurify;
const allowed =
  "h1 h2 h3 h4 h5 h6 p span div b i u em strong sup sub s code pre blockquote a img ul ol li dl dt dd hr br table thead tbody tfoot tr th td summary details label kbd del mark ins samp var abbr".split(
    " ",
  );

function prepare(html) {
  const doc = purify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: allowed,
    ALLOWED_ATTR: ["class", "alt", "open", "colspan", "rowspan", "start"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
  for (const img of doc.querySelectorAll("img")) {
    const note = document.createElement("span");
    note.className = "placeholder";
    note.textContent = "Image · " + (img.alt || "hidden in this preview");
    img.replaceWith(note);
  }
  for (const a of doc.querySelectorAll("a")) {
    a.title = "Links are inactive in local previews";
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
    b.className = "copy";
    b.textContent = "Copy";
    b.setAttribute("aria-label", "Copy code");
    pre.replaceWith(box);
    box.append(pre, b);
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
      setTimeout(() => (b.textContent = "Copy"), 1800);
    };
  }
}

addEventListener("message", async ({ source, origin, data }) => {
  if (self === parent || source !== parent || origin !== location.origin || !data || typeof data !== "object")
    return;
  document.documentElement.dataset.theme = data.theme;
  if (!("html" in data)) return;
  try {
    const y = data.keep ? scrollY : 0;
    const doc = prepare(data.html);
    MathJax.texReset();
    // Bound the amount of work and yield between batches so Cancel stays responsive.
    const deadline = performance.now() + 3500;
    let count = 0;
    for (const block of doc.querySelectorAll("span.arithmatex,div.arithmatex")) {
      const formula = block.textContent.trim(),
        display = formula.startsWith("$$");
      const text = display ? formula.slice(2, -2) : formula.slice(1, -1);
      if (++count > 1000 || performance.now() > deadline) break;
      if (count % 20 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
      if (text.length > 4000) continue;
      try {
        const math = MathJax.tex2svg(text, { display });
        if (!math.querySelector("[data-mml-node=merror],a,image,foreignObject,[data-mjx-error]")) {
          block.replaceChildren(math);
        }
      } catch {
        block.textContent = formula;
      }
    }
    article.replaceChildren(doc);
    scrollTo(0, y);
    post({
      done: data.id,
      links: article.querySelectorAll("a,.placeholder").length,
      plain: [...article.querySelectorAll(".arithmatex")].filter((n) => !n.querySelector("mjx-container"))
        .length,
    });
  } catch {
    post({ fail: data.id });
  }
});
