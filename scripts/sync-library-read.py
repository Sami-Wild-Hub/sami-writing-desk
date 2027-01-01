"""阿毛书屋和 story-brook 的两向同步，各自有变化才写：已读记录写成 library/read.json，main 上的 library/books 和 library/read-ratings.json 发布到网站。

Reads: Firebase RTDB households/<householdId>/libraryRead、GitHub Sami-Wild-Hub/story-brook library/books、library/read-ratings.json
Writes: GitHub Sami-Wild-Hub/story-brook library/read.json (JSON)、Firebase RTDB households/<householdId>/library（经 ../story-brook 的 publish.py）、
        scripts/library-published.sha（上次发布的 library/books 和 read-ratings.json 的 sha）、scripts/sync-library-read.log（只记提交、发布和失败）
"""

from __future__ import annotations

import argparse
import base64
import json
import subprocess
import sys
import traceback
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
    for step in (sync_read, publish_books):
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
