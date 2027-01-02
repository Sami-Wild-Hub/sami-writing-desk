"""校验并发布 story-brook 的推书卡片和已读书的分项评分到 FamilyHub RTDB。

Reads: ../story-brook/library/books/*.json、library/read-ratings.json (JSON)
Writes: Firebase RTDB households/<householdId>/library
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

from library_db import HOUSEHOLD, household_node

CATEGORIES = {"Literary", "类型文学", "Nonfiction"}
GENDERS = {"♂", "♀", ""}
AWARD_KINDS = {"获奖", "短名单", "长名单", "提名"}
ERAS = {"1914 年以前", "1914–1939", "二战时期", "战后至 1960 年代", "1970 年代以后"}
COMPARE_HEADING = "和你读过的书比（调研补充）"
TAG_KEYS = ("年代", "地区", "题材")
THEMES = {
    "金融与银行", "航运与商行", "家业与继承", "婚姻与旧情", "社交与名誉",
    "旧案与身世", "职场与制度", "战争与离散", "犯罪与黑帮", "幻想", "回忆录",
}


def _is_num(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _is_half_star(value: object) -> bool:
    return _is_num(value) and 1 <= value <= 5 and (value * 2) % 1 == 0


def _is_str_list(value: object, *, non_empty_items: bool = True) -> bool:
    if not isinstance(value, list):
        return False
    return all(isinstance(x, str) and (bool(x.strip()) if non_empty_items else True) for x in value)


def _validate_ratings(ratings: object, errors: list[str]) -> None:
    if not isinstance(ratings, dict):
        errors.append("ratings must be an object")
        return
    scale = ratings.get("scale")
    if not _is_num(scale) or scale <= 0:
        errors.append("ratings.scale must be a positive number")
    if "estimated" in ratings and not isinstance(ratings["estimated"], bool):
        errors.append("ratings.estimated must be a boolean")
    if "compare" in ratings and (not isinstance(ratings["compare"], str) or not ratings["compare"].strip()):
        errors.append("ratings.compare must be a non-empty string")
    items = ratings.get("items")
    if not isinstance(items, list) or not items:
        errors.append("ratings.items must be a non-empty list")
        return
    for idx, item in enumerate(items):
        if not isinstance(item, list) or len(item) not in (2, 3):
            errors.append(f"ratings.items[{idx}] must have 2 or 3 elements")
            continue
        if not isinstance(item[0], str) or not item[0].strip():
            errors.append(f"ratings.items[{idx}][0] must be a non-empty string")
        if not _is_num(item[1]):
            errors.append(f"ratings.items[{idx}][1] must be a number")
        if len(item) == 3 and item[2] is not None and not _is_num(item[2]):
            errors.append(f"ratings.items[{idx}][2] must be a number or null")


def validate_book(book: object, source: str) -> list[str]:
    errors: list[str] = []
    if not isinstance(book, dict):
        return [f"{source}: root must be a JSON object"]
    if not isinstance(book.get("title"), str) or not book["title"].strip():
        errors.append("title must be a non-empty string")
    if not isinstance(book.get("author"), str) or not book["author"].strip():
        errors.append("author must be a non-empty string")
    if book.get("gender") not in GENDERS:
        errors.append("gender must be ♂, ♀ or empty")
    year = book.get("year")
    if not isinstance(year, int) or isinstance(year, bool):
        errors.append("year must be an integer")
    language = book.get("language")
    if language is not None and language != "zh":
        errors.append("language must be 'zh'")
    pages = book.get("pages")
    if pages is not None and (not isinstance(pages, int) or isinstance(pages, bool) or pages <= 0):
        errors.append("pages must be a positive integer")
    words = book.get("words")
    if words is not None and (not isinstance(words, int) or isinstance(words, bool) or words <= 0):
        errors.append("words must be a positive integer")
    goodreads = book.get("goodreads")
    if goodreads is not None and not (
        isinstance(goodreads, list) and len(goodreads) == 2 and _is_num(goodreads[0]) and 0 < goodreads[0] <= 5
        and isinstance(goodreads[1], int) and not isinstance(goodreads[1], bool) and goodreads[1] > 0
    ):
        errors.append("goodreads must be [average, rating count]")
    douban = book.get("douban")
    if douban is not None and not (
        isinstance(douban, list) and len(douban) == 2 and _is_num(douban[0]) and 0 < douban[0] <= 10
        and isinstance(douban[1], int) and not isinstance(douban[1], bool) and douban[1] > 0
    ):
        errors.append("douban must be [average, rating count]")
    jjwxc = book.get("jjwxc")
    if jjwxc is not None and not (
        isinstance(jjwxc, list) and len(jjwxc) == 2 and _is_num(jjwxc[0]) and 0 < jjwxc[0] <= 10
        and isinstance(jjwxc[1], int) and not isinstance(jjwxc[1], bool) and jjwxc[1] > 0
    ):
        errors.append("jjwxc must be [average, collection count]")
    if book.get("category") not in CATEGORIES:
        errors.append(f"category must be one of {sorted(CATEGORIES)}")
    if not _is_str_list(book.get("novels")):
        errors.append("novels must be a list of non-empty strings")
    recommend = book.get("recommend")
    if recommend is not None and not _is_half_star(recommend):
        errors.append("recommend must be null or 1..5 in 0.5 steps")
    cover = book.get("cover")
    if cover != "" and not (isinstance(cover, str) and cover.startswith("https://")):
        errors.append("cover must be an https:// URL, or an empty string for a text cover")
    _validate_book_details(book, errors)
    return [f"{source}: {err}" for err in errors]


def _validate_book_details(book: dict, errors: list[str]) -> None:
    awards = book.get("awards")
    if not isinstance(awards, list) or any(
        not isinstance(a, list) or len(a) != 2 or a[0] not in AWARD_KINDS or not isinstance(a[1], str) or not a[1].strip()
        for a in awards
    ):
        errors.append("awards must be a list of [kind, text] pairs")
    era = book.get("era")
    if not isinstance(era, list) or any(e not in ERAS for e in era):
        errors.append("era contains invalid value")
    tags = book.get("tags")
    if not isinstance(tags, dict) or any(k not in tags or not _is_str_list(tags[k]) for k in TAG_KEYS):
        errors.append("tags must have string-list keys 年代, 地区, 题材")
    elif any(t not in THEMES for t in tags["题材"]):
        errors.append("tags.题材 contains unknown theme")
    if not _is_str_list(book.get("reason")) or not book.get("reason"):
        errors.append("reason must be a non-empty list of strings")
    if not _is_str_list(book.get("blurb")) or not book.get("blurb"):
        errors.append("blurb must be a non-empty list of strings")
    if "ratings" in book and book["ratings"] is not None:
        _validate_ratings(book["ratings"], errors)
    more = book.get("more")
    if not isinstance(more, list) or any(
        not isinstance(m, list) or len(m) != 2 or not isinstance(m[0], str) or not m[0].strip() or not _is_str_list(m[1]) or not m[1]
        for m in more
    ):
        errors.append("more must be a list of [heading, paragraphs]")
    else:
        if any(" | " in text for _, paragraphs in more for text in paragraphs):
            errors.append("more contains a bare table row; write it as 列名：值；列名：值")
        if COMPARE_HEADING not in [heading for heading, _ in more]:
            errors.append(f"more must have a section titled {COMPARE_HEADING}")
    links = book.get("links")
    if not isinstance(links, dict) or any(
        not isinstance(k, str) or not k.strip() or not isinstance(v, str) or not v.startswith("https://")
        for k, v in links.items()
    ):
        errors.append("links must map labels to https:// URLs")
    chats = book.get("chats")
    if not isinstance(chats, list) or any(
        not isinstance(c, list) or len(c) != 2 or not all(isinstance(x, str) and x.strip() for x in c)
        for c in chats
    ):
        errors.append("chats must be a list of [title, id] pairs")


def load_books(books_dir: Path) -> list[dict]:
    files = sorted(books_dir.glob("*.json"))
    if not files:
        raise ValueError(f"No book JSON files found in {books_dir}")
    books: list[dict] = []
    all_errors: list[str] = []
    for path in files:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            all_errors.append(f"{path.name}: invalid JSON ({exc})")
            continue
        # Read records point at a book by its file name, so it has to be a valid RTDB key.
        if not re.fullmatch(r"[a-z0-9-]{1,100}", path.stem):
            all_errors.append(f"{path.name}: file name must be lowercase letters, digits and hyphens")
        errors = validate_book(data, path.name)
        all_errors.extend(errors)
        if not errors:
            books.append({"slug": path.stem, **data})
    if all_errors:
        raise ValueError("\n".join(all_errors))
    return books


def load_read_ratings(path: Path) -> dict[str, dict]:
    """没有书卡分项评分的已读书，按阅读记录的 id 给的估计；没有这个文件就是空的。"""
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    errors: list[str] = []
    for key, entry in data.items():
        if not isinstance(entry, dict) or not isinstance(entry.get("by"), str) or not entry["by"].strip():
            errors.append(f"{key}: by must name who gave the scores")
            continue
        items = entry.get("items")
        if not isinstance(items, list) or not items or any(
            not isinstance(i, list) or len(i) != 2 or not isinstance(i[0], str) or not i[0].strip() or not _is_num(i[1]) or not 0 <= i[1] <= 10
            for i in items
        ):
            errors.append(f"{key}: items must be a non-empty list of [dimension, 0..10]")
    if errors:
        raise ValueError("\n".join(f"{path.name}: {error}" for error in errors))
    return {key: {"by": entry["by"], "items": entry["items"]} for key, entry in data.items()}


def publish_books(books: list[dict], read_ratings: dict[str, dict], household_id: str) -> str:
    updated_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    # RTDB drops empty arrays and nulls, so store the validated book list as one JSON string.
    household_node(household_id, "library").set({
        "books": json.dumps(books, ensure_ascii=False),
        "readRatings": json.dumps(read_ratings, ensure_ascii=False),
        "updatedAt": updated_at,
    })
    return updated_at


def default_books_dir() -> Path:
    return Path(__file__).resolve().parents[2] / "story-brook" / "library" / "books"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate and publish story-brook library books to Firebase RTDB.")
    parser.add_argument("--books-dir", type=Path, default=default_books_dir(), help="Directory containing *.json book files")
    parser.add_argument("--household", default=HOUSEHOLD, help="Target household ID")
    parser.add_argument("--dry-run", action="store_true", help="Validate only; do not write to Firebase")
    args = parser.parse_args(argv)

    try:
        books = load_books(args.books_dir)
        read_ratings = load_read_ratings(args.books_dir.parent / "read-ratings.json")
    except (OSError, ValueError) as exc:
        print(f"Validation failed:\n{exc}", file=sys.stderr)
        return 1

    if args.dry_run:
        print(f"Dry run OK: {len(books)} books and {len(read_ratings)} read-book ratings validated from {args.books_dir}")
        return 0

    updated_at = publish_books(books, read_ratings, args.household)
    print(f"Published {len(books)} books to households/{args.household}/library at {updated_at}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
