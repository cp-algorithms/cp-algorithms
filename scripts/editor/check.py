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


def check_source(source):
    expect(source).to_be_visible()
    aligned = source.evaluate("""el => !!CSS.highlights &&
        el.scrollHeight === document.querySelector('#numbers').scrollHeight""")
    if aligned:
        expect(source).to_contain_class("highlighted")
    else:
        expect(source).not_to_contain_class("highlighted")
        assert source.evaluate("el => getComputedStyle(el).color === getComputedStyle(el.parentElement).color")


def check(browser, root, path, width, interrupt=False):
    context = browser.new_context(viewport={"width": width, "height": 850}, service_workers="block")
    requested, unexpected = [], []
    remote_images = []
    retry = interrupt
    held = []
    sample_ready = []

    def serve(route):
        nonlocal interrupt
        request = route.request
        url = urlsplit(request.url)
        # Exercise remote images offline. No request leaves the test browser.
        if url.hostname in {"upload.wikimedia.org", "example.invalid"}:
            assert request.resource_type == "image" and request.method == "GET"
            assert url.scheme == "https" and "referer" not in request.headers
            remote_images.append(request.url)
            route.fulfill(content_type="image/svg+xml", body='<svg xmlns="http://www.w3.org/2000/svg" width="50" height="20"/>')
            return
        file = (root / url.path.lstrip("/")).resolve()
        if (url.netloc != "editor.test" or request.method != "GET" or url.query
                or not file.is_relative_to(root) or not file.is_file()):
            unexpected.append(request.url)
            route.abort()
            return
        if request.resource_type != "image":
            requested.append(file.name)
        if interrupt and file.name == "pyodide.mjs":
            interrupt = False
            sample_ready.append(page.locator("#status").get_attribute("data-kind"))
            route.abort()
            return
        if width < 720 and file.name == "pyodide.mjs":
            held.append((route, file))
            return
        route.fulfill(path=file)

    context.route("**/*", serve)
    page = context.new_page()
    if width < 720:
        # Exercise native text throughout the narrow-screen editing test.
        page.add_init_script("Object.defineProperty(CSS, 'highlights', { value: undefined })")
    page.on("pageerror", lambda error: unexpected.append(str(error)))
    page.add_init_script("""document.addEventListener("securitypolicyviolation", event =>
        console.error("Blocked in editor: " + event.violatedDirective))""")
    page.on("console", lambda msg: unexpected.append(msg.text) if msg.text.startswith("Blocked in editor:") else None)
    page.goto("https://editor.test/" + path)
    source = page.locator("#source")
    expect(source).to_have_value(re.compile("Example article"))
    assert page.locator("header img").evaluate("image => image.naturalWidth > 0")
    expect(page.locator("#example")).to_be_enabled()
    expect(page.locator("[data-mode=result]")).to_be_enabled()
    page.locator("#about").click()
    help_dialog = page.locator("dialog.md-typeset")
    expect(help_dialog.get_by_role("link", name="How to Contribute")).to_have_attribute("href", re.compile("contrib.html$"))
    help_dialog.get_by_role("button", name="Close").click()
    expect(help_dialog).to_be_hidden()
    status = page.locator("#status")
    if retry:
        expect(status).to_have_attribute("data-kind", "error", timeout=15000)
        # The sample should already be visible before Python begins loading.
        assert sample_ready == ["ok"], sample_ready
        expect(source).to_have_value(re.compile("Example article"))
        page.locator("#retry").click()
    expect(status).to_have_attribute("data-kind", "ok", timeout=35000)
    check_source(source)
    if width < 720:
        page.locator("[data-mode=result]").click()
    frame = page.frame_locator("iframe")
    expect(page.locator("iframe")).to_have_attribute("sandbox", "allow-scripts allow-modals")
    assert frame.locator("body").evaluate("() => self.origin === 'null' && location.origin === 'https://editor.test'")
    expect(frame.locator("mjx-container svg")).to_have_count(1)
    expect(frame.locator("pre code")).to_contain_text("return gcd")
    # Check the actual print target without opening a system dialog in CI.
    printer = page.get_by_role("button", name="Print / Save as PDF")
    frame.locator("body").evaluate("""body => {
        window.print = () => { body.dataset.printed = document.querySelector('h1').textContent; };
    }""")
    printer.click()
    expect(frame.locator("body")).to_have_attribute("data-printed", "Example article")
    if page.evaluate("!!CSS.highlights"):
        assert page.evaluate("""() => {
            const [first] = CSS.highlights.get("keyword");
            return first.startContainer.data.slice(first.startOffset, first.endOffset) === "int";
        }""")
    expect(page.locator("#numbers .math").first).to_have_text("$$a^2 + b^2 = c^2$$")
    page.locator("label[for=__palette_1]").click()
    expect(frame.locator("body")).to_have_attribute("data-md-color-scheme", "slate")
    page.locator("label[for=__palette_0]").click()
    expect(frame.locator("body")).to_have_attribute("data-md-color-scheme", "cpalgo")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.locator(".md-search__button" if width > 720 else "label[for=__search]").click()
    search = page.get_by_role("combobox", name="Search", exact=True)
    search.fill("Dijkstra")
    expect(page.locator('a[role=option][href*="dijkstra"]').first).to_be_visible()
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    expect(search).to_be_hidden()

    page.select_option("#example", index=1)
    expect(frame.locator("h1")).to_have_text("Binary Exponentiation")
    if width > 720:
        check_source(source)
        assert source.evaluate("""el => el.value === Array.from(
            document.querySelectorAll('#numbers > div'), line => line.textContent).join('\\n')""")
    formulas = frame.locator("span.arithmatex:has(mjx-assistive-mml)")
    assert formulas.evaluate_all("""nodes => nodes.length > 0 && nodes.every(el =>
        el.scrollWidth <= el.clientWidth || el.clientWidth >= el.parentElement.clientWidth - 1)""")

    # Simulate a slow first equation without adding a real delay to CI.
    frame.locator("body").evaluate("""() => {
        const render = MathJax.tex2svg;
        MathJax.tex2svg = function (...args) {
            MathJax.tex2svg = render;
            const now = performance.now.bind(performance);
            performance.now = () => now() + 4000;
            return render.apply(this, args);
        };
    }""")
    page.select_option("#example", label="Continued fractions")
    expect(frame.locator(".admonition.info").first).to_contain_text("Definition", timeout=25000)
    frame.locator("body").evaluate("() => delete performance.now")
    expect(frame.locator(".arithmatex:not(:has(mjx-container))")).to_have_count(0)
    # Even the longest example should appear before Python is available.
    if width < 720:
        assert "pyodide.asm.wasm" not in requested
        route, file = held.pop()
        route.fulfill(path=file)
    diagram = frame.locator('img[src$="/Stern-brocot-index.svg"]')
    expect(diagram).to_have_attribute("width", "500px")
    expect(diagram).to_have_js_property("naturalWidth", 50)
    assert any(url.endswith("/Stern-brocot-index.svg") for url in remote_images)
    if page.evaluate("!!CSS.highlights"):
        assert page.evaluate("""() => {
            const words = name => Array.from(CSS.highlights.get(name),
                r => r.startContainer.data.slice(r.startOffset, r.endOffset));
            return words("tag").includes("<img") && words("attribute").includes("src")
                && words("comment").some(text => text.startsWith("# check if a < b"))
                && words("call").includes("less");
        }""")
    frame.locator("details.example summary").first.click()
    expect(frame.locator("details.example[open]").first).to_be_visible()
    if width > 720:
        # Highlighting array indices used to change wrapping in the Python example.
        page.set_viewport_size({"width": 900, "height": 850})
        check_source(source)
        page.set_viewport_size({"width": width, "height": 850})

    graph = diagram
    page.locator("label[for=__palette_1]").click()
    expect(frame.locator("body")).to_have_attribute("data-md-color-scheme", "slate")
    page.emulate_media(media="print")
    expect(graph).to_have_css("filter", "none")
    expect(graph).to_have_css("mix-blend-mode", "normal")
    for event, scheme in [("beforeprint", "cpalgo"), ("afterprint", "slate")]:
        frame.locator("body").evaluate("(_, event) => dispatchEvent(new Event(event))", event)
        expect(frame.locator("body")).to_have_attribute("data-md-color-scheme", scheme)
    page.emulate_media(media="screen")
    page.locator("label[for=__palette_0]").click()
    # Draft the next cases in another example. Continued fractions is reopened unchanged below.
    page.select_option("#example", index=1)
    expect(frame.locator("h1")).to_have_text("Binary Exponentiation")

    page.get_by_role("button", name="Markdown", exact=True).click()
    long_formula = "$" + "x" * 4001 + "$"
    source.fill("# Second draft\n\n[link](other.md) ![plot](https://example.invalid/plot.png)\n\n"
                "![icon](apple-touch-icon.png) ![graph](2SAT.png)\n\n"
                "=== \"First\"\n    One\n\n=== \"Second\"\n    Two\n\n" + long_formula)
    source.press("Control+Enter")
    expect(frame.locator("h1")).to_have_text("Second draft", timeout=35000)
    assert "pyodide.asm.wasm" in requested
    before = requested.copy()
    expect(frame.locator("article a[href]")).to_have_count(0)
    expect(frame.locator("article img[alt=plot]")).to_have_js_property("naturalWidth", 50)
    for alt in ["icon", "graph"]:
        assert frame.locator(f"article img[alt={alt}]").evaluate("img => img.decode().then(() => img.naturalWidth > 0)")
    assert "https://example.invalid/plot.png" in remote_images
    frame.get_by_role("tab", name="First").press("ArrowRight")
    expect(frame.get_by_role("tabpanel", name="Second")).to_be_visible()
    expect(status).to_contain_text("shown as TeX")
    expect(frame.locator(".arithmatex")).to_have_text(long_formula)

    # A prose edit can reuse the rendered math. A changed definition must
    # invalidate even later formulas whose own source did not change.
    page.locator("[data-mode=source]").click()
    math = r"$\newcommand{\term}{x}$ and $\term$"
    source.fill("# Initial\n\n" + math)
    source.press("Control+Enter")
    expect(frame.locator("h1")).to_have_text("Initial")
    symbols = frame.locator("mjx-container")
    expect(symbols).to_have_count(2)
    symbols.last.evaluate("node => window.previous = node")
    page.locator("[data-mode=source]").click()
    source.fill("# Prose edit\n\n" + math)
    source.press("Control+Enter")
    expect(frame.locator("h1")).to_have_text("Prose edit")
    assert symbols.last.evaluate("node => node === window.previous")
    page.locator("[data-mode=source]").click()
    source.fill("# Math edit\n\n" + math.replace("{x}", "{y}"))
    source.press("Control+Enter")
    expect(frame.locator("h1")).to_have_text("Math edit")
    assert symbols.last.evaluate("node => node !== window.previous")
    expect(symbols.last.locator("mi")).to_have_text("y")

    # A remote image that never decodes must not prevent printing the table.
    frame.locator("body").evaluate("""() => {
        const image = HTMLImageElement.prototype, decode = image.decode;
        image.decode = () => {
            image.decode = decode;
            return new Promise(() => {});
        };
    }""")
    page.locator("[data-mode=source]").click()
    source.fill("# Table\n\n![plot](https://example.invalid/plot.png)\n\n"
                + "| Heading " * 8 + "|\n" + "| --- " * 8 + "|\n" + "| Cell " * 8 + "|")
    source.press("Control+Enter")
    expect(frame.locator("th")).to_have_count(8)
    expect(printer).to_be_enabled(timeout=6000)
    page.emulate_media(media="print")
    assert frame.locator("table").evaluate("t => t.getBoundingClientRect().right <= innerWidth")
    page.emulate_media(media="screen")

    # Cases from Ternary Search, Josephus and Continued Fractions.
    page.get_by_role("button", name="Markdown", exact=True).click()
    source.fill('---\ntags: [Translated]\n---\t\n\n# Example\n\n'
                '!!! info "Definition"\n    Text\n\n??? hint "Proof"\n    Details\n\n'
                '$$a=b$$ \n$$c=d$$\n\n'
                + "$" + "a+" * 80 + "z$\n\n"
                + '<figure><img src="plot.png"><figcaption>Plot</figcaption></figure>\n\n'
                + "A long paragraph. " * 30 + "\n\n```cpp\n" + "x" * 120 + "\n```")
    source.press("Control+Enter")
    expect(frame.locator("h1")).to_have_text("Example")
    expect(frame.locator("article")).not_to_contain_text("Translated")
    expect(frame.locator(".admonition.info .admonition-title")).to_have_text("Definition")
    expect(frame.locator(".admonition")).to_have_css("border-left-width", "4px")
    # Printing shows collapsed blocks, then restores the reader's choice.
    for event, count in [("beforeprint", 1), ("afterprint", 0)]:
        frame.locator("body").evaluate("(_, event) => dispatchEvent(new Event(event))", event)
        expect(frame.locator("details[open]")).to_have_count(count)
    frame.locator("summary").press("Enter")
    expect(frame.locator("details[open] p")).to_be_visible()
    expect(frame.locator("mjx-container svg")).to_have_count(3)
    assert frame.locator("span.arithmatex").evaluate("el => el.clientWidth > 0 && el.scrollWidth > el.clientWidth")
    expect(frame.locator("figure figcaption")).to_have_text("Plot")
    expect(frame.locator("figure .placeholder")).to_contain_text("plot.png")
    assert frame.locator("article").evaluate("el => el.getBoundingClientRect().right <= innerWidth")
    page.locator("[data-mode=source]").click()
    source.fill("# First edit")
    source.fill("# Latest edit")
    expect(printer).to_be_disabled()
    expect(status).to_have_attribute("data-kind", "ok")
    check_source(source)
    page.locator("[data-mode=result]").click()
    expect(frame.locator("h1")).to_have_text("Latest edit")
    expect(printer).to_be_enabled()
    page.keyboard.press("Control+p")
    expect(frame.locator("body")).to_have_attribute("data-printed", "Latest edit")
    page.select_option("#example", label="Continued fractions")
    expect(frame.locator("summary").first).to_be_visible()
    expect(printer).to_be_enabled()
    frame.locator("summary").first.press("Meta+p")
    expect(frame.locator("body")).to_have_attribute("data-printed", "Continued fractions")
    if width > 720:
        page.locator("#split").click()
        source.evaluate("el => el.scrollTop = el.scrollHeight")
        reader = page.frames[1]
        expect(frame.locator("article > :last-child")).to_be_in_viewport()
        assert reader.evaluate("Math.abs(scrollY + innerHeight - document.documentElement.scrollHeight) <= 1")
        reader.evaluate("scrollTo(0, 0)")
        expect(source).to_have_js_property("scrollTop", 0)
        page.locator("#sync").uncheck()
        source.evaluate("el => el.scrollTop = 400")
        source.press("Control+Enter")
        expect(status).to_have_attribute("data-kind", "ok")
        assert reader.evaluate("scrollY") == 0
    assert requested == before and not unexpected, (requested, unexpected)
    context.close()


def main():
    build = Path("public").resolve()
    with sync_playwright() as playwright, tempfile.TemporaryDirectory() as tmp:
        browser = playwright.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            chromium_sandbox=True, ignore_default_args=["--hide-scrollbars"],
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
