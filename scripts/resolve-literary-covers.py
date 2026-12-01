#!/usr/bin/env python3
"""Resolve book covers into static build assets. Never substitute an unrelated title."""
import concurrent.futures
import html
import json
import re
import struct
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlencode, urljoin, urlparse
from urllib.request import Request, urlopen

root = Path(sys.argv[1] if len(sys.argv) > 1 else "dist/literary-events")
catalog = json.loads((root / "events.json").read_text(encoding="utf-8"))
out = root / "covers"
out.mkdir(exist_ok=True)

def get(url, maximum=4_000_000):
    if urlparse(url).scheme != "https":
        raise ValueError("HTTPS required")
    req = Request(url, headers={"User-Agent": "LiteraryEventsCoverResolver/1.0", "Accept": "*/*"})
    with urlopen(req, timeout=10) as response:
        if urlparse(response.geturl()).scheme != "https":
            raise ValueError("Insecure redirect")
        content = response.read(maximum + 1)
        if len(content) > maximum:
            raise ValueError("Response too large")
        return content

def image_dimensions(data):
    if data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) >= 24:
        return "png", *struct.unpack(">II", data[16:24])
    if data.startswith(b"\xff\xd8"):
        pos = 2
        while pos + 4 < len(data):
            if data[pos] != 255:
                break
            while pos < len(data) and data[pos] == 255:
                pos += 1
            marker = data[pos]
            pos += 1
            if marker in (0xD8, 0xD9) or 0xD0 <= marker <= 0xD7:
                continue
            if pos + 2 > len(data):
                break
            size = int.from_bytes(data[pos:pos+2], "big")
            if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF) and size >= 7:
                h,w = struct.unpack(">HH", data[pos+3:pos+7])
                return "jpg",w,h
            if size < 2:
                break
            pos += size
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP" and data[12:16] == b"VP8X" and len(data) >= 30:
        return "webp", 1+int.from_bytes(data[24:27],"little"), 1+int.from_bytes(data[27:30],"little")
    raise ValueError("Not a supported image")

def norm(s):
    return re.sub(r"[^a-z0-9]", "", s.lower())

class Meta(HTMLParser):
    def __init__(self):
        super().__init__()
        self.meta = {}
    def handle_starttag(self, tag, attrs):
        if tag == "meta":
            a = dict(attrs)
            key = a.get("property") or a.get("name")
            if key and a.get("content"):
                self.meta.setdefault(key.lower(), a["content"])

def publisher_images(e):
    yield from e.get("coverSources", [])
    source = e.get("bookSource", "")
    if not source:
        return
    try:
        page = get(source).decode("utf-8", errors="replace")
        p = Meta()
        p.feed(page)
        title = p.meta.get("og:title", "") or p.meta.get("twitter:title", "")
        image = p.meta.get("og:image", "") or p.meta.get("twitter:image", "")
        if norm(e["book"]) in norm(title) and image and not re.search(r"logo|placeholder|default|social-card", image, re.I):
            yield urljoin(source, html.unescape(image))
    except Exception:
        pass

def google_images(e, ids):
    for isbn in ids:
        try:
            api = "https://www.googleapis.com/books/v1/volumes?" + urlencode({"q":"isbn:"+isbn,"maxResults":5})
            for item in json.loads(get(api)).get("items", []):
                v = item.get("volumeInfo", {})
                found = {x.get("identifier") for x in v.get("industryIdentifiers", [])}
                if isbn not in found or norm(e["book"]) not in norm(v.get("title", "")):
                    continue
                author = norm(e.get("bookAuthor", ""))
                if author and not any(author in norm(a) for a in v.get("authors", [])):
                    continue
                for k in ("large", "medium", "thumbnail", "smallThumbnail"):
                    url = v.get("imageLinks", {}).get(k)
                    if url:
                        yield re.sub(r"^http:", "https:", url)
        except Exception:
            pass

def resolve(e):
    if not e.get("book") or not re.fullmatch(r"[a-zA-Z0-9_-]+", e.get("id", "")):
        return None
    ids = list(dict.fromkeys(i for i in [e.get("isbn"), *e.get("alternateIsbns", [])] if i and re.fullmatch(r"\d{13}", i)))
    seen = set()
    def candidates():
        for u in publisher_images(e):
            yield "Publisher / author", u
        for u in google_images(e, ids):
            yield "Google Books", u
        for i in ids:
            yield "Open Library", f"https://covers.openlibrary.org/b/isbn/{i}-M.jpg?default=false"
    for provider,url in candidates():
        if not url or url in seen:
            continue
        seen.add(url)
        try:
            data = get(url)
            ext,w,h = image_dimensions(data)
            if w < 80 or h < 120 or not 1.05 < h/w < 2.4:
                continue
            name = e["id"]+"."+ext
            (out/name).write_bytes(data)
            return e["id"], {"path":"covers/"+name,"provider":provider,"source":url}
        except Exception:
            continue
    print("Cover unresolved:",e["book"],flush=True)
    return None

with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
    resolved = dict(x for x in pool.map(resolve, catalog["events"]) if x)
(out / "manifest.json").write_text(json.dumps(resolved, ensure_ascii=False, indent=2)+"\n",encoding="utf-8")
print(f"Resolved {len(resolved)} cover images from {len(catalog['events'])} records.")
