import { loadPyodide } from "./runtime/pyodide.mjs";

async function start() {
  const dir = new URL("runtime/", import.meta.url);
  const [py, ...wheels] = await Promise.all([
    loadPyodide({ indexURL: dir.href }),
    ...["markdown.zip", "pymdown.zip", "pygments.zip"].map(async (name) => {
      const response = await fetch(new URL(name, dir));
      if (!response.ok) throw Error("Could not load " + name);
      return response.arrayBuffer();
    }),
  ]);
  for (const wheel of wheels) py.unpackArchive(wheel, "zip");
  // The draft is a string argument. Never run templates or includes.
  py.runPython(String.raw`
from markdown import Markdown
from pymdownx import emoji
import re

extensions = {
    "pymdownx.arithmatex": {"generic": True, "tex_inline_wrap": ["$", "$"], "tex_block_wrap": ["$$", "$$"]},
    "pymdownx.highlight": {},
    "admonition": {},
    "pymdownx.details": {},
    "pymdownx.superfences": {},
    "pymdownx.tabbed": {"alternate_style": True},
    "pymdownx.emoji": {"emoji_index": emoji.twemoji, "emoji_generator": emoji.to_alt},
    "attr_list": {},
    "tables": {},
}

def render(source):
    text = re.sub(r"\A---\n.*?\n---(?:\n|$)", "", source, flags=re.S, count=1)
    text = re.sub(r"{%\s*(?:end)?raw\s*%}", "", text)
    return Markdown(extensions=list(extensions), extension_configs=extensions).convert(text)
`);
  return py.globals.get("render");
}

let renderer;
self.onmessage = async ({ data: { id, text } }) => {
  try {
    renderer ??= start();
    const render = await renderer;
    const html = render(text);
    if (html.length > 2400000) throw Error("Output too large");
    postMessage({ id, html });
  } catch {
    postMessage({ id, error: true });
  }
};
