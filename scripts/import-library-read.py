"""把 Goodreads 已读导出写成阿毛书屋的已读记录；已有的记录一律跳过，可重复运行。

Reads: GitHub leahthemule/reading-history goodreads/read_books.json（或 --export 文件）、--extras 文件、
       Firebase RTDB households/<householdId>/library
Writes: Firebase RTDB households/<householdId>/libraryRead
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import unicodedata
from pathlib import Path

from library_db import HOUSEHOLD, household_node

EXPORT = "repos/leahthemule/reading-history/contents/goodreads/read_books.json"
SERIES = re.compile(r" \(([^()]*#[\d.]+)\)$")


def _norm(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", text.replace("&", "and").replace("'", "")).strip()


def _key(title: str, author: str) -> tuple[str, str]:
    """书名去掉系列和副标题，加作者。"""
    return _norm(re.split(r": | \[| \(", title)[0]), _norm(author)


def build_record(book: dict, extra: dict, recs: dict[tuple[str, str], dict]) -> tuple[str, dict]:
    """返回 (记录编号, 记录)。推书里已有的书用它的 slug 作编号，和网站标「读完了」一致。"""
    series = SERIES.search(book["title"])
    rec = recs.get(_key(book["title"], book["author"]))
    record = {
        "title": book["title"][:series.start()] if series else book["title"],
        "author": book["author"],
        "series": series[1] if series else None,
        "goodreads": book["goodreads_book_id"],
        "cover": rec["cover"] if rec else extra.get("cover"),
        "rating": book["user_rating"] or None,
        "date": (book["date_read"] or "").replace("/", "-") or None,
        "review": extra.get("review"),
        "rec": rec["slug"] if rec else None,
    }
    record_id = rec["slug"] if rec else f"goodreads-{book['goodreads_book_id']}"
    return record_id, {key: value for key, value in record.items() if value is not None}


def load_export(path: Path | None) -> list[dict]:
    if path:
        return json.loads(path.read_text(encoding="utf-8"))
    return json.loads(subprocess.check_output(["gh", "api", EXPORT, "-H", "Accept: application/vnd.github.raw"]))


def main() -> int:
    parser = argparse.ArgumentParser(description="Import the Goodreads read list into the library read records.")
    parser.add_argument("--export", type=Path, help="Local copy of read_books.json; fetched from GitHub by default")
    parser.add_argument("--extras", type=Path, help='JSON {goodreadsId: {"cover": url, "review": text}} for what the export lacks')
    parser.add_argument("--household", default=HOUSEHOLD, help="Target household ID")
    parser.add_argument("--dry-run", action="store_true", help="Report only; do not write to Firebase")
    args = parser.parse_args()

    recs = json.loads(household_node(args.household, "library/books").get() or "[]")
    if not recs or any("slug" not in rec for rec in recs):
        parser.error("published recommendations have no slug; run publish-library.py first")
    by_key = {_key(rec["title"], rec["author"]): rec for rec in recs}
    extras = json.loads(args.extras.read_text(encoding="utf-8")) if args.extras else {}
    node = household_node(args.household, "libraryRead")
    existing = node.get() or {}
    known = {record.get("goodreads") for record in existing.values()} - {None}

    export = load_export(args.export)
    built = [build_record(book, extras.get(book["goodreads_book_id"], {}), by_key) for book in export]
    missing = {key: record for key, record in built if key not in existing and record["goodreads"] not in known}
    if missing and not args.dry_run:
        node.update(missing)
    linked = [record["title"] for record in missing.values() if "rec" in record]
    print(f"{'Would add' if args.dry_run else 'Added'} {len(missing)} of {len(export)} books to households/{args.household}/libraryRead; "
          f"{len(export) - len(missing)} already there; linked to a recommendation: {', '.join(linked) or 'none'}; "
          f"without a cover: {sum('cover' not in record for record in missing.values())}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
