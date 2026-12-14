"""Prepare the browser editor runtime before running Zensical."""
import hashlib
from html import unescape
import io
import json
from pathlib import Path
import re
import tarfile
import urllib.request
from urllib.parse import quote

from markdown import Markdown
from zensical.config import get_builtin_theme_dir, parse_config

ASSETS = Path(__file__).resolve().parents[2] / "src/editor/runtime"


def article_settings():
    config = parse_config(str(ASSETS.parents[2] / "mkdocs.yml"))
    # Share the article parser, never the site's template or file-loading plugins.
    supported = {
        "tables", "pymdownx.arithmatex", "pymdownx.highlight", "admonition",
        "pymdownx.details", "pymdownx.superfences", "pymdownx.tabbed",
        "attr_list", "pymdownx.emoji", "meta",
    }
    settings = {
        name: config["mdx_configs"][name] if name != "pymdownx.emoji" else {}
        for name in config["markdown_extensions"] if name in supported
    }
    (ASSETS / "markdown.json").write_text(json.dumps(settings))

    # The theme filenames contain a hash. Reference the same files as the site.
    folder = Path("assets/stylesheets") / config["theme"]["variant"]
    styles = []
    for name in ("main", "palette"):
        path, = (Path(get_builtin_theme_dir()) / folder).glob(f"{name}.*.min.css")
        styles.append(f'@import url("../../{folder}/{path.name}");\n')
    (ASSETS / "theme.css").write_text("".join(styles))
    return settings


def image_paths(src):
    # Drafts have no filename. Resolve a short path only when it is unique
    # across topic directories, and always support the full project path.
    paths = {}
    aliases = {}
    for file in sorted(src.rglob("*")):
        path = file.relative_to(src)
        if path.parts[0] in {"overrides", "editor"} or file.suffix.lower() not in {
            ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".avif",
        } or not file.is_file():
            continue
        name = path.as_posix()
        paths[name] = quote(name)
        if len(path.parts) > 1:
            short = path.relative_to(path.parts[0]).as_posix()
            aliases[short] = None if short in aliases else paths[name]
    return {key: value for key, value in aliases.items() if value} | paths


def download(url, digest):
    with urllib.request.urlopen(url, timeout=60) as response:
        data = response.read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Unexpected SHA-256 for {url}")
    return data


def npm(package, version, digest, files):
    url = f"https://registry.npmjs.org/{package}/-/{package}-{version}.tgz"
    with tarfile.open(fileobj=io.BytesIO(download(url, digest)), mode="r:gz") as archive:
        for src, dest in files.items():
            (ASSETS / dest).write_bytes(archive.extractfile("package/" + src).read())


def build():
    ASSETS.mkdir(exist_ok=True)
    settings = article_settings()
    npm("pyodide", "314.0.8", "9a52704e0ae5b07aaacb8e4fed9f1658e8024694a078695ea45ac79dee4cefcb",
        {name: name for name in ("pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm",
                                 "pyodide-lock.json", "python_stdlib.zip")})
    npm("dompurify", "3.4.12", "4fd255d4cd435ffc74d59b7ffa8b4a92f8e4a7fc84faf1d0f9d298cd7d741616",
        {"dist/purify.min.js": "purify.min.js", "LICENSE": "DOMPurify-LICENSE.txt"})
    npm("mathjax", "3.2.2", "1b9c0a1c44df864e915690558e72adb9cc5203360daefd385084ced3b6c64c09",
        {"es5/tex-svg.js": "tex-svg.js", "LICENSE": "MathJax-LICENSE.txt"})

    # Pyodide embeds CPython. The npm package omits their license files.
    for name, path, digest in [
        ("Pyodide", "pyodide/pyodide/314.0.8/LICENSE",
         "1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5"),
        ("Python", "python/cpython/v3.14.2/LICENSE",
         "b0e25a78cffb43f4d92de8b61ccfa1f1f98ecbc22330b54b5251e7b6ba010231"),
    ]:
        (ASSETS / f"{name}-LICENSE.txt").write_bytes(
            download("https://raw.githubusercontent.com/" + path, digest))

    # Wheels are ZIP files. Preserve their metadata and licenses.
    for name, path, digest in [
        ("markdown", "81/6f/1fa8970e960e5c832874399e6efa564870ade8206d57fef5d5e296b834f5/markdown-3.11.3-py3-none-any.whl",
         "e1a31a112232504d753e5c01bb8c2de90d3f0ba986b063e10770cf7695b09e73"),
        ("pymdown", "09/ea/6efb2c6c3dd91156bad5e46c292164a9115a35a83cac285f0ed8e7d3a810/pymdown_extensions-13.1-py3-none-any.whl",
         "093d1fab98168526d98fbb17aa5c9da68eef3664324f6b25ebbf78b2709babeb"),
        ("pygments", "71/46/17f022dd3e953bf20a04a028a21ec746d942f8d2af30fa0f124fa0e6a684/pygments-2.21.0-py3-none-any.whl",
         "2363c69b61c4a97c838da3b130dcd6468f4848992b21a82f2a63ec34377137d9"),
    ]:
        (ASSETS / f"{name}.zip").write_bytes(
            download("https://files.pythonhosted.org/packages/" + path, digest))

    # Read the actual examples as text, without embedding drafts in a script.
    src = ASSETS.parents[1]
    images = json.dumps(list(image_paths(src).items()))
    (ASSETS / "images.js").write_text(f"const articleImages = new Map({images});\n")
    samples = [(src / name).read_text() for name in
               ("algebra/binary-exp.md", "graph/breadth-first-search.md", "graph/2SAT.md",
                "algebra/continued-fractions.md")]
    # Render the starter from the actual textarea with the article extensions.
    page = (src / "preview.md").read_text()
    source = unescape(re.search(r"<textarea\b[^>]*>\n?(.*?)</textarea>", page, re.S)[1])
    def preview(text):
        # Keep the article metadata in the editor, but out of the reader.
        text = re.sub(r"\A---[ \t]*\n.*?\n---[ \t]*(?:\n|$)", "", text, flags=re.S, count=1)
        return Markdown(extensions=list(settings), extension_configs=settings).convert(text)

    (ASSETS / "examples.json").write_text(json.dumps({
        "examples": samples, "source": source, "html": preview(source),
        "rendered": [preview(text) for text in samples],
    }))


if __name__ == "__main__":
    build()
