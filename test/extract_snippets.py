#!/usr/bin/python3
import re
import os

def write_snippet(name, lines):
    file_name = '{}.h'.format(name)
    with open(file_name, 'w') as f:
        for line in lines:
            f.write(line)

def iter_snippets(filepath):
    snippet_start = re.compile(r"^\s*```\{.cpp\s+file=(\S+)\}$")
    snippet_end = re.compile(r"^\s*```$")

    with open(filepath) as f:
        in_snippet = False;
        for line in f:
            m_start = snippet_start.match(line)
            m_end = snippet_end.match(line)

            if in_snippet and m_end:
                in_snippet = False
                yield snippet_name, lines

            if in_snippet:
                lines.append(line)
            elif m_start:
                snippet_name = m_start.group(1)
                lines = []
                in_snippet = True


if __name__ == '__main__':
    for subdir, dirs, files in os.walk('../src/'):
        for filename in files:
            if filename.endswith(".md"):
                for name, lines in iter_snippets(os.path.join(subdir, filename)):
                    write_snippet(name, lines)
