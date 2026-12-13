"""Check that the C++ snippets tested from Markdown survive the site build."""
from pathlib import Path

from bs4 import BeautifulSoup

from extract_snippets import iter_snippets


def normalize(code):
    # Markdown expands tabs and the highlighter trims trailing whitespace.
    return "\n".join(line.rstrip() for line in code.expandtabs(4).splitlines()).strip("\n")


def main():
    failures = []
    count = 0
    # Topic directories contain the articles. The top-level contribution
    # guide shows the fence syntax itself as an example.
    for source in sorted(Path("src").glob("*/**/*.md")):
        snippets = list(iter_snippets(source))
        if not snippets:
            continue

        page = Path("public") / source.relative_to("src").with_suffix(".html")
        soup = BeautifulSoup(page.read_text(encoding="utf-8"), "html.parser")
        rendered = [normalize(block.get_text()) for block in soup.select("article pre code")]
        for name, lines in snippets:
            count += 1
            code = normalize("".join(lines))
            if code in rendered:
                rendered.remove(code)
            else:
                failures.append(f"{source}: snippet {name} changed or missing in {page}")

    if not count:
        raise SystemExit("No named C++ snippets found under src/. Run from the repository root.")
    if failures:
        raise SystemExit("\n".join(failures))
    print(f"Checked {count} rendered C++ snippets.")


if __name__ == "__main__":
    main()
