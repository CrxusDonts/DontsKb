#!/usr/bin/env python3
"""Check inline Markdown file links; external URLs and heading anchors are not fetched."""

from pathlib import Path
import sys
from urllib.parse import unquote, urlsplit


IGNORED = {".git", "target", ".superpowers", ".local", "__pycache__", "node_modules", "dist"}


def inline_targets(line: str):
    """Scan the supported inline-link syntax once, including image targets."""
    cursor = 0
    while cursor < len(line):
        label_start = line.find("[", cursor)
        if label_start < 0:
            return
        label_end = line.find("]", label_start + 1)
        if label_end < 0:
            return
        cursor = label_end + 1
        if line[cursor:cursor + 1] != "(":
            continue
        target_end = line.find(")", cursor + 1)
        if target_end < 0:
            return
        if target_end > cursor + 1:
            yield line[cursor + 1:target_end].strip().split(' "', 1)[0].strip("<>")
        cursor = target_end + 1


def document_targets(document: Path):
    fence = None
    for number, line in enumerate(document.read_text(encoding="utf-8").splitlines(), 1):
        stripped = line.lstrip()
        marker = ""
        if stripped.startswith(("```", "~~~")):
            marker = stripped[:len(stripped) - len(stripped.lstrip(stripped[0]))]
        if marker:
            if fence is None:
                fence = marker
            elif marker[0] == fence[0] and len(marker) >= len(fence):
                fence = None
            continue
        if fence is not None:
            continue
        for target in inline_targets(line):
            yield number, target


def check_document(root: Path, document: Path) -> list[str]:
    repository = next((parent for parent in (root, *root.parents) if (parent / ".git").exists()), root)
    errors = []
    for number, target in document_targets(document):
        parsed = urlsplit(target)
        if parsed.scheme or parsed.netloc or not parsed.path:
            continue
        path = unquote(parsed.path)
        resolved = (repository / path.lstrip("/") if path.startswith("/") else document.parent / path).resolve()
        source = f"{document.relative_to(root)}:{number}"
        if not resolved.is_relative_to(repository):
            errors.append(f"{source}: outside repository: {target}")
        elif not resolved.exists():
            errors.append(f"{source}: missing target: {target}")
    return errors


def check(root: Path) -> tuple[int, list[str]]:
    errors = []
    count = 0
    for document in sorted(root.rglob("*.md")):
        if IGNORED.intersection(document.relative_to(root).parts):
            continue
        count += 1
        errors.extend(check_document(root, document))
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
