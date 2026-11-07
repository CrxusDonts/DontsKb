#!/usr/bin/env python3
"""Check inline Markdown file links; external URLs and heading anchors are not fetched."""

from pathlib import Path
import re
import sys
from urllib.parse import unquote, urlsplit


LINK = re.compile(r"!?\[[^\]\n]*\]\(([^)\n]+)\)")
FENCE = re.compile(r"^\s*(`{3,}|~{3,}).*$")
IGNORED = {".git", "target", ".superpowers", ".local", "__pycache__"}


def check(root: Path) -> tuple[int, list[str]]:
    errors = []
    count = 0
    for document in sorted(root.rglob("*.md")):
        if IGNORED.intersection(document.relative_to(root).parts):
            continue
        count += 1
        fence = None
        for number, line in enumerate(document.read_text(encoding="utf-8").splitlines(), 1):
            marker = FENCE.match(line)
            if marker:
                token = marker.group(1)
                if fence is None:
                    fence = token
                elif token[0] == fence[0] and len(token) >= len(fence):
                    fence = None
                continue
            if fence is not None:
                continue
            for match in LINK.finditer(line):
                target = match.group(1).strip().split(' "', 1)[0].strip("<>")
                parsed = urlsplit(target)
                if parsed.scheme or parsed.netloc or not parsed.path:
                    continue
                path = unquote(parsed.path)
                resolved = (root / path.lstrip("/") if path.startswith("/") else document.parent / path).resolve()
                source = f"{document.relative_to(root)}:{number}"
                if not resolved.is_relative_to(root):
                    errors.append(f"{source}: outside repository: {target}")
                elif not resolved.exists():
                    errors.append(f"{source}: missing target: {target}")
    return count, errors


def main() -> int:
    root = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[1]
    if not root.is_dir():
        print(f"Not a directory: {root}", file=sys.stderr)
        return 2
    count, errors = check(root)
    for error in errors:
        print(error)
    print(f"Checked {count} Markdown files; {len(errors)} broken local links.")
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
