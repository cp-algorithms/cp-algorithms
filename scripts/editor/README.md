# Browser article preview

Open `/preview.html` to edit Markdown alongside the rendered article.
Drafts are converted in the browser. The editor never falls back to the
old Cloud Function.

Opening the editor loads the renderer and previews the sample. The preview
updates after a 450 ms typing pause. Press Ctrl+Enter or ⌘+Enter to update
immediately. In split view, **Sync scroll** follows the corresponding section
in either direction. Turn it off to scroll independently. On small screens
switch between **Markdown** and **Preview**. Copy your draft before leaving.

The editor uses the article header, search and saved palette for the current
site. A PR preview has its own palette. Try **Continued fractions (admonitions)**
to edit a definition and a collapsible example. The Markdown pane colors
common markup, formulas and code tokens as you type. It falls back to plain
text if the CSS Custom Highlight API is unavailable or the line-number
mirror and the textarea wrap to different heights.
The rendered code uses Pygments.

## Build and check

From the repository root, with Python 3.11 and Chrome or Chromium installed,
use a virtual environment so the installer and the editor share one Python:

```sh
python3 -m venv .venv
. .venv/bin/activate
scripts/install-zensical.sh
python3 -m pip install -r scripts/preview-requirements.txt playwright==1.66.0
python3 scripts/editor/build.py
zensical build --strict
python3 scripts/editor/check.py
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
```

Open <http://127.0.0.1:8000/preview.html>. The build downloads pinned
releases, checks their SHA-256 hashes and copies the runtime and licenses
into `src/editor/runtime/` for Zensical to copy.
Keep generated files out of source control. When
updating Pyodide, check the Python version in `pyodide-lock.json` and update
both license files. The Python wheels retain their license metadata.

The browser test serves the built files at the root and under a simulated
PR prefix. It rejects external requests and checks automatic rendering,
scrolling, tabs, failed downloads, retry and the long-formula fallback. Also try
the longer examples in both themes, cancel during startup and preview again.
When updating Zensical or the shared header, check the inline script hashes in
`src/overrides/editor.html`. Review any changed scripts before updating the
hashes. The editor omits analytics, remote fonts and GitHub statistics.

## How it works

The editor starts a Pyodide worker and a sandboxed reader. The worker
loads Python Markdown and its extensions from the same site. It passes the
draft to a new parser on each render. The [preview publisher](../README-previews.md)
rewrites the module URL and the reader's `data-src` independently. This lets the
reader load whether the publisher treats it as a page or a bundled asset.

`build.py` reads Zensical's resolved `mkdocs.yml` settings for the extensions
listed in `article_settings`, including tables, admonitions, collapsible
sections, tabs, highlighting and math. Check new extensions before adding
them to that list. The reader uses the site's theme and `extra.css`, with
local controls for tabs and code copying. It uses Unicode emoji and
MathJax SVG output. It skips heading permalinks and the table of contents.

Treat draft HTML as untrusted. The reader uses DOMPurify, disables links and
images, and converts supported formulas to SVG with MathJax. Keep the frame
sandboxed without same-origin access. The editor sends the fragment to that
frame only. It does not store drafts, send them to a server or evaluate
template expressions.
Use the normal site build to check navigation, links, images, inline SVG,
redirects and macros.

The editor limits drafts to 100,000 UTF-16 code units and 10,000 lines.
It stops the worker on cancellation or a 30-second timeout. The reader
yields every 20 formulas and processes up to 1,000 per draft. It leaves
longer expressions (over 4,000 characters) and any beyond the count limit
as TeX. A single synchronous formula can delay cancellation.
