"""把数据库里的已读记录写成 story-brook 的 library/read.json，内容有变才提交。数据库为准，单向。

Reads: Firebase RTDB households/<householdId>/libraryRead
Writes: GitHub Sami-Wild-Hub/story-brook library/read.json (JSON)、scripts/sync-library-read.log（只记提交和失败）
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
FIELDS = ("title", "author", "series", "goodreads", "rating", "date", "review", "rec", "cover")


def render(records: dict[str, dict]) -> str:
    """最近读完的在前；同样的记录总是得到同样的文本。"""
    ordered = sorted(sorted(records.items()), key=lambda item: item[1].get("date", ""), reverse=True)
    books = [{"id": key, **{field: record[field] for field in FIELDS if field in record}} for key, record in ordered]
    return json.dumps(books, ensure_ascii=False, indent=2) + "\n"


def gh(*args: str, body: dict | None = None) -> subprocess.CompletedProcess:
    # pythonw has no console, so without this flag every gh call would open one.
    return subprocess.run(["gh", "api", *args], input=json.dumps(body) if body else None, capture_output=True,
                          text=True, encoding="utf-8", creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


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


def log(message: str) -> None:
    with LOG.open("a", encoding="utf-8") as file:
        file.write(f"{datetime.now():%Y-%m-%d %H:%M:%S} {message}\n")


def main() -> int:
    parser = argparse.ArgumentParser(description="Commit the library read records to story-brook when they changed.")
    parser.add_argument("--household", default=HOUSEHOLD, help="Source household ID")
    parser.add_argument("--repo", default="Sami-Wild-Hub/story-brook")
    parser.add_argument("--branch", default="main")
    args = parser.parse_args()
    try:
        records = household_node(args.household, "libraryRead").get() or {}
        commit = push(render(records), args.repo, args.branch)
    except Exception:
        log(traceback.format_exc())
        raise
    if commit:
        log(f"{len(records)} books, commit {commit}")
    if sys.stdout:
        print(f"{len(records)} books: {f'committed {commit}' if commit else 'no change'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
