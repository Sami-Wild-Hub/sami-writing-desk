"""阿毛书屋和 story-brook 的两向同步，各自有变化才写：library/reads/ 里 GPT 记的已读存进网站后删掉文件，已读记录写成 library/read.json，main 上的 library/books 和 library/read-ratings.json 发布到网站。

Reads: Firebase RTDB households/<householdId>/libraryRead、GitHub Sami-Wild-Hub/story-brook library/reads/*.json (JSON)、library/books、library/read-ratings.json
Writes: GitHub Sami-Wild-Hub/story-brook library/read.json (JSON)、library/reads/*.json（存好即删）、
        Firebase RTDB households/<householdId>/libraryRead、library（后者经 ../story-brook 的 publish.py）、
        scripts/library-published.sha（上次发布的 library/books 和 read-ratings.json 的 sha）、scripts/sync-library-read.log（只记提交、发布和失败）
"""

from __future__ import annotations

import argparse
import base64
import json
import re
import subprocess
import sys
import traceback
import unicodedata
from datetime import datetime
from pathlib import Path

from library_db import HOUSEHOLD, household_node

LOG = Path(__file__).with_suffix(".log")
PUBLISHED = Path(__file__).with_name("library-published.sha")
PUBLISH = Path(__file__).resolve().parents[2] / "story-brook" / "library" / "tools" / "publish.py"
# pythonw has no console, so without this flag every child process would open one.
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
FIELDS = ("title", "author", "series", "goodreads", "rating", "date", "review", "rec", "cover")
# A record under this prefix holds her own sub-scores of the book whose id follows, one "Prose 8.5" per line of its review.
SCORES = "scores--"
DISCARDED = "discarded--"
SLUG = re.compile(r"[a-z0-9]+(-[a-z0-9]+)*")
DATE = re.compile(r"(19|20)\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])")
# What a library/reads file may hold; the same limits as libraryRead in FamilyHub's database.rules.json, which this script's account bypasses.
INBOX = {
    "title": lambda x: isinstance(x, str) and 0 < len(x) <= 500,
    "author": lambda x: isinstance(x, str) and 0 < len(x) <= 300,
    "rating": lambda x: type(x) in (int, float) and 1 <= x <= 5,
    "date": lambda x: isinstance(x, str) and bool(DATE.fullmatch(x)),
    "review": lambda x: isinstance(x, str) and len(x) <= 50000,
}


def same_book(a: dict, b: dict) -> bool:
    def key(book: dict) -> list[str]:
        return [re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", book[field]).casefold()) for field in ("title", "author")]
    return key(a) == key(b)


def place_read(slug: str, entry: dict, card: dict | None, records: dict[str, dict]) -> tuple[str, dict]:
    """返回 (记录编号, 要写的字段)。网站上已有这本书就只补它空着的字段。"""
    bad = [] if isinstance(entry, dict) else ["不是 JSON 对象"]
    if not bad:
        bad = [f"{key} 不合格" for key in {"title", "author", *entry} if key not in INBOX or not INBOX[key](entry.get(key))]
    if not SLUG.fullmatch(slug) or len(slug) > 100:
        bad.append("文件名不合格")
    if bad:
        raise ValueError(f"library/reads/{slug}.json：{'、'.join(sorted(bad))}")
    fields = dict(entry)
    if card:
        goodreads = re.search(r"/book/show/(\d+)", (card.get("links") or {}).get("Goodreads", ""))
        fields |= {"title": card["title"], "author": card["author"], "rec": slug}
        fields |= {"cover": card["cover"]} if card.get("cover") else {}
        fields |= {"goodreads": goodreads[1]} if goodreads else {}
    read = {key: record for key, record in records.items() if not key.startswith((SCORES, DISCARDED))}
    found = next((key for key, record in read.items()
                  if key == slug or record.get("rec") == slug or same_book(record, fields)), slug)
    return found, {key: value for key, value in fields.items() if key not in read.get(found, {})}


def render(records: dict[str, dict]) -> str:
    """最近读完的在前；同样的记录总是得到同样的文本。"""
    kept = {key: record for key, record in records.items() if not key.startswith(SCORES)}
    ordered = sorted(sorted(kept.items()), key=lambda item: item[1].get("date", ""), reverse=True)
    books = [{"id": key, **{field: record[field] for field in FIELDS if field in record}} for key, record in ordered]
    for book in books:
        if mine := records.get(SCORES + book["id"]):
            book["scores"] = {name: float(score) for name, score in (line.rsplit(" ", 1) for line in mine["review"].splitlines())}
    return json.dumps(books, ensure_ascii=False, indent=2) + "\n"


def gh(*args: str, body: dict | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(["gh", "api", *args], input=json.dumps(body) if body else None, capture_output=True,
                          text=True, encoding="utf-8", creationflags=NO_WINDOW)


def push(text: str, repo: str, branch: str) -> str | None:
    """内容不同才提交，返回 commit；没有变化返回 None。"""
    url = f"repos/{repo}/contents/library/read.json"
    current = gh(f"{url}?ref={branch}")
    if current.returncode and "HTTP 404" not in current.stderr:
        raise RuntimeError(current.stderr.strip())
    old = json.loads(current.stdout) if not current.returncode else None
    if old and base64.b64decode(old["content"]).decode("utf-8") == text:
        return None
    body = {"message": "Sync library/read.json from 阿毛书屋", "branch": branch,
            "content": base64.b64encode(text.encode("utf-8")).decode("ascii"), **({"sha": old["sha"]} if old else {})}
    result = gh("-X", "PUT", url, "--input", "-", body=body)
    if result.returncode:
        raise RuntimeError(result.stderr.strip())
    return json.loads(result.stdout)["commit"]["sha"]


def load(path: str, args: argparse.Namespace):
    """main 上的文件或目录，GitHub contents API 的返回；没有就是 None。"""
    result = gh(f"repos/{args.repo}/contents/{path}?ref={args.branch}")
    if not result.returncode:
        return json.loads(result.stdout)
    if "HTTP 404" in result.stderr:
        return None
    raise RuntimeError(result.stderr.strip())


def take_reads(args: argparse.Namespace) -> str | None:
    """先写数据库再删文件，中途断了下一轮重做也不会重复。格式不对的文件留着，报错，不挡别的。"""
    files = [item for item in load("library/reads", args) or [] if item["name"].endswith(".json")]
    if not files:
        return None
    node = household_node(args.household, "libraryRead")
    done, failed = [], []
    for item in files:
        slug = item["name"][:-5]
        try:
            file = load(item["path"], args)
            entry = json.loads(base64.b64decode(file["content"]).decode("utf-8-sig"))
            card = load(f"library/books/{slug}.json", args) if SLUG.fullmatch(slug) else None
            card = card and json.loads(base64.b64decode(card["content"]).decode("utf-8-sig"))
            record_id, fields = place_read(slug, entry, card, node.get() or {})
            if fields:
                node.child(record_id).update(fields)
            result = gh("-X", "DELETE", f"repos/{args.repo}/contents/{item['path']}", "--input", "-", body={
                "message": f"Read record saved to 阿毛书屋: {slug}", "sha": file["sha"], "branch": args.branch})
            if result.returncode:
                raise RuntimeError(result.stderr.strip())
            done.append(f"{record_id} ({', '.join(fields) or 'already there'})")
        except (ValueError, RuntimeError) as error:
            failed.append(str(error))
    if done:
        log(f"saved reads: {'; '.join(done)}")
    if failed:
        raise RuntimeError("; ".join(failed))
    return None


def sync_read(args: argparse.Namespace) -> str | None:
    records = household_node(args.household, "libraryRead").get() or {}
    commit = push(render(records), args.repo, args.branch)
    return commit and f"{len(records)} records, commit {commit}"


def publish_books(args: argparse.Namespace) -> str | None:
    """书卡或已读书的分项评分和上次发布的不同才发布；失败不记 sha，下一轮重试。"""
    current = gh(f"repos/{args.repo}/git/trees/{args.branch}:library", "--jq",
                 '[.tree[] | select(.path == "books" or .path == "read-ratings.json") | .sha] | join(" ")')
    if current.returncode:
        raise RuntimeError(current.stderr.strip())
    sha = current.stdout.strip()
    if PUBLISHED.exists() and PUBLISHED.read_text(encoding="utf-8") == sha:
        return None
    # python.exe rather than pythonw: git, started by publish.py, inherits its hidden console.
    result = subprocess.run([Path(sys.executable).with_name("python.exe"), "-u", "-X", "utf8", PUBLISH, "--household", args.household],
                            capture_output=True, text=True, encoding="utf-8", creationflags=NO_WINDOW)
    if result.returncode:
        raise RuntimeError(f"publish failed\n{result.stderr.strip()}")
    PUBLISHED.write_text(sha, encoding="utf-8")
    return result.stdout.strip().splitlines()[-1]


def log(message: str) -> None:
    with LOG.open("a", encoding="utf-8") as file:
        file.write(f"{datetime.now():%Y-%m-%d %H:%M:%S} {message}\n")


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync read records to story-brook and publish its book cards, each only when changed.")
    parser.add_argument("--household", default=HOUSEHOLD, help="Household ID")
    parser.add_argument("--repo", default="Sami-Wild-Hub/story-brook")
    parser.add_argument("--branch", default="main")
    args = parser.parse_args()
    failed = False
    for step in (take_reads, sync_read, publish_books):
        try:
            done = step(args)
        except Exception:
            failed = True
            done = traceback.format_exc()
        if done:
            log(done)
        if sys.stdout:
            print(f"{step.__name__}: {done or 'no change'}")
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
