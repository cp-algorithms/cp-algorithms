"""Render the built page with Chromium, allowing only local static files."""
from pathlib import Path
import re
import shutil
import sys
import tempfile
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from article_previews import EDITOR, publish


def check(browser, root, path, width, interrupt=False):
    context = browser.new_context(viewport={"width": width, "height": 850}, service_workers="block")
    requested, unexpected = [], []

    def serve(route):
        nonlocal interrupt
        request = route.request
        url = urlsplit(request.url)
        file = (root / url.path.lstrip("/")).resolve()
        if (url.netloc != "editor.test" or request.method != "GET" or url.query
                or not file.is_relative_to(root) or not file.is_file()):
            unexpected.append(request.url)
            route.abort()
            return
        requested.append(file.name)
        if interrupt and file.name == "pyodide.mjs":
            interrupt = False
            route.abort()
            return
        route.fulfill(path=file)

    context.route("**/*", serve)
    page = context.new_page()
    page.goto("https://editor.test/" + path)
    source = page.locator("#source")
    expect(source).to_have_value(re.compile("Example article"))
    assert page.locator("header img").evaluate("image => image.naturalWidth > 0")
    assert not {"worker.js", "pyodide.asm.wasm", "tex-svg.js"}.intersection(requested)
    expect(page.locator("#example")).to_be_enabled()
    expect(page.locator("#render")).to_be_enabled()
    expect(page.get_by_role("link", name="How to Contribute")).to_have_attribute("href", re.compile("contrib.html$"))
    status = page.locator("#status")
    if interrupt:
        draft = source.input_value()
        source.press("Control+Enter")
        expect(status).to_have_text("Could not render")
        expect(source).to_have_value(draft)
        page.locator("#render").click()
    else:
        source.press("Control+Enter")
    expect(status).to_have_text("Up to date", timeout=35000)
    frame = page.frame_locator("iframe")
    expect(page.locator("iframe")).to_have_attribute("sandbox", "allow-scripts")
    expect(frame.locator("mjx-container svg")).to_have_count(1)
    expect(frame.locator("pre code")).to_contain_text("return gcd")
    assert "pyodide.asm.wasm" in requested
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    page.get_by_role("button", name="Editor", exact=True).click()
    before = requested.copy()
    long_formula = "$" + "x" * 4001 + "$"
    source.fill("# Second draft\n\n[link](other.md) ![plot](https://example.invalid/plot.png)\n\n"
                "=== \"First\"\n    One\n\n=== \"Second\"\n    Two\n\n" + long_formula)
    page.locator("#render").click()
    expect(frame.locator("h1")).to_have_text("Second draft")
    expect(frame.locator("article a[href], article img")).to_have_count(0)
    expect(frame.locator(".placeholder")).to_contain_text("plot")
    frame.get_by_role("tab", name="First").press("ArrowRight")
    expect(frame.get_by_role("tabpanel", name="Second")).to_be_visible()
    expect(page.locator("#message")).to_contain_text("shown as TeX")
    expect(frame.locator(".arithmatex")).to_have_text(long_formula)
    assert requested == before and not unexpected, (requested, unexpected)
    context.close()


def main():
    build = Path("public").resolve()
    with sync_playwright() as playwright, tempfile.TemporaryDirectory() as tmp:
        browser = playwright.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            chromium_sandbox=True,
        )
        check(browser, build, EDITOR, 1360, interrupt=True)
        root = Path(tmp).resolve()
        site = root / "project"
        # Exercise the real PR asset rewriting under a nested Pages prefix.
        (site / "preview").mkdir(parents=True)
        (site / "preview/index.json").write_text('{"main":{"pages":{}}}')
        publish(build, site, 123, ["src/editor/app.js"], site_url="https://editor.test/project/")
        check(browser, root, f"project/123/{EDITOR}", 390)
        browser.close()


if __name__ == "__main__":
    main()
