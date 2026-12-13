import { loadPyodide } from "./runtime/pyodide.mjs";

async function start() {
  const dir = new URL("runtime/", import.meta.url);
  const [py, settings, ...wheels] = await Promise.all([
    loadPyodide({ indexURL: dir.href }),
    fetch(new URL("markdown.json", dir)).then((response) => response.text()),
    ...["markdown.zip", "pymdown.zip", "pygments.zip"].map(async (name) => {
      const response = await fetch(new URL(name, dir));
      if (!response.ok) throw Error("Could not load " + name);
      return response.arrayBuffer();
    }),
  ]);
  for (const wheel of wheels) py.unpackArchive(wheel, "zip");
  py.globals.set("settings", settings);
  // The draft is a string argument. Never run templates or includes.
  py.runPython(String.raw`
from markdown import Markdown
from pymdownx import emoji
import json
import re

extensions = json.loads(settings)
if "pymdownx.emoji" in extensions:
    extensions["pymdownx.emoji"] = {"emoji_index": emoji.twemoji, "emoji_generator": emoji.to_alt}

def render(source):
    text = re.sub(r"\A---[ \t]*\n.*?\n---[ \t]*(?:\n|$)", "", source, flags=re.S, count=1)
    text = re.sub(r"{%\s*(?:end)?raw\s*%}", "", text)
    return Markdown(extensions=list(extensions), extension_configs=extensions).convert(text)
`);
  return py.globals.get("render");
}

let renderer, latest;
self.onmessage = async ({ data: { id, text } }) => {
  latest = id;
  try {
    renderer ??= start();
    const render = await renderer;
    if (id !== latest) return;
    const html = render(text);
    if (html.length > 2400000) throw Error("Output too large");
    postMessage({ id, html });
  } catch {
    postMessage({ id, error: true });
  }
};
