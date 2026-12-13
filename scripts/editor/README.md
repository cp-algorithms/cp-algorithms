# Browser article preview

Open `/preview.html` to edit Markdown alongside the rendered article.
Drafts are converted in the browser. The editor never falls back to the
old Cloud Function.

Press **Preview** or Ctrl+Enter to load the renderer and convert the draft.
The source and result scroll independently. On small screens use **Editor**
to return to the draft. Copy your text before reloading or leaving the page.

## Build and check

From the repository root, with Python 3.11 and Chrome or Chromium installed, run:

```sh
scripts/install-zensical.sh
python -m pip install -r scripts/preview-requirements.txt playwright==1.66.0
python scripts/editor/build.py
zensical build --strict
python scripts/editor/check.py
python -m http.server 8000 --bind 127.0.0.1 --directory public
```

Open <http://127.0.0.1:8000/preview.html>. The build downloads pinned
releases, checks their SHA-256 hashes and copies the runtime and licenses
into `src/editor/runtime/` for Zensical to copy.
Keep generated files out of source control. When
updating Pyodide, check the Python version in `pyodide-lock.json` and update
both license files. The Python wheels retain their license metadata.

The browser test serves the built files at the root and under a simulated
PR prefix. It rejects external requests and checks lazy loading, rendering,
tabs, a failed download and retry, and the long-formula fallback. Also try
the longer examples in both themes, cancel during startup and preview again.

## How it works

The first preview starts a Pyodide worker and a sandboxed reader. The worker
loads Python Markdown and its extensions from the same site. It passes the
draft to a new parser on each render. Keep its extension list aligned with
`mkdocs.yml`. Only the editor page needs these assets. The [preview publisher](../README-previews.md)
includes them when it selects that page and rewrites the module URL. The
worker and reader resolve sibling files relative to that module.

Treat draft HTML as untrusted. The reader uses DOMPurify, disables links and
images, and converts supported formulas to SVG with MathJax. Keep the frame
sandboxed without same-origin access. The editor sends the fragment to that
frame only. It does not store drafts, send them to a server or evaluate
template expressions.
Use the normal site build to check navigation, images and macros.

The editor limits drafts to 100,000 UTF-16 code units and 10,000 lines.
It stops the worker on cancellation or a 30-second timeout. The reader
checks its time budget between formulas. After 3.5 seconds or 1,000 formulas
it leaves remaining expressions as TeX. A single synchronous formula
can still run past that budget.
