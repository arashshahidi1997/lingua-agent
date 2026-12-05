"""The newest episode of DW's "Langsam gesprochene Nachrichten", from DW's own podcast feed.

What this does and doesn't do, and why:
- DW's robots.txt (checked 2026-12-05) says DW content is for personal, non-commercial use and that tools
  "designed to data mine or scrape the content using automated means" need DW's written permission. So
  lingua does **not** fetch or parse DW's article pages. It reads DW's public podcast RSS feed, the one DW
  publishes for podcast apps, the way a podcast app does: the newest item's title, date, page link and MP3
  link. The robots.txt of the feed host is checked before each fetch.
- The transcript comes from the learner: they open the DW page (the link), copy the text and paste it into
  lingua. It is kept only in that learner's data dir (`${data_dir}/news/dw/`), never in the repo.
- The audio plays from DW's own URL in the browser; lingua never downloads or re-hosts it.
- Offline, or when the feed changes shape, `latest()` returns the last episode it saw (marked stale) or
  raises `NewsUnavailable` with a message the reader shows next to the plain link.
"""

from __future__ import annotations

import json
import re
import time
import urllib.robotparser
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

from pydantic import BaseModel

from ..config import Settings

SHOW_URL = "https://www.dw.com/langsamenachrichten"
FEED_URL = "https://rss.dw.com/xml/DKpodcast_lgn_de"
USER_AGENT = "lingua-agent/0.1 (personal language study; podcast feed reader)"
TIMEOUT = 10.0
FEED_TTL = 30 * 60          # the feed says <ttl>10</ttl>; one check per half hour is plenty
ROBOTS_TTL = 24 * 3600
MAX_TEXT = 20_000

_EPISODE_ID = re.compile(r"^\d{1,14}$")
_ALLOWED_PAGE_HOSTS = ("dw.com", "www.dw.com", "learngerman.dw.com")


class NewsUnavailable(RuntimeError):
    pass


class Episode(BaseModel):
    id: str
    title: str
    published: str             # ISO date-time (UTC)
    page_url: str              # the DW page with the text; opened by the learner, never fetched here
    audio_url: str | None = None
    duration: str | None = None


class Latest(BaseModel):
    episode: Episode
    show_url: str = SHOW_URL
    fetched_at: str
    stale: bool = False        # the feed couldn't be reached; this is the last episode seen
    note: str = ""


def _dir(settings: Settings) -> Path:
    return settings.data_dir / "news" / "dw"


def valid_id(episode_id: str) -> bool:
    return bool(_EPISODE_ID.match(episode_id))


def _https(url: str, hosts: tuple[str, ...] | None = None) -> str | None:
    """Keep a link only if it is https (http upgraded) on an expected host; drop the tracking query."""
    try:
        parts = urlsplit(url.strip())
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return None
    host = parts.hostname.lower()
    if hosts is not None and host not in hosts:
        return None
    if hosts is None and not (host == "dw.com" or host.endswith(".dw.com") or host.endswith(".akamaihd.net")):
        return None
    return urlunsplit(("https", parts.netloc, parts.path, "", ""))


def parse_feed(xml_text: str | bytes) -> Episode:
    """The newest item of the feed. Raises `NewsUnavailable` if it isn't the shape we know."""
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError as exc:
        raise NewsUnavailable("DW's feed couldn't be read (it may have changed).") from exc
    items = root.findall("./channel/item")
    episodes: list[tuple[datetime, Episode]] = []
    for item in items:
        guid = (item.findtext("guid") or "").strip()
        title = (item.findtext("title") or "").strip()
        link = _https(item.findtext("link") or "", _ALLOWED_PAGE_HOSTS)
        if not (valid_id(guid) and title and link):
            continue
        try:
            when = parsedate_to_datetime((item.findtext("pubDate") or "").strip()).astimezone(UTC)
        except (TypeError, ValueError):
            continue
        enclosure = item.find("enclosure")
        audio = None
        if enclosure is not None and (enclosure.get("type") or "").startswith("audio/"):
            audio = _https(enclosure.get("url") or "")
        duration = item.findtext("{http://www.itunes.com/dtds/podcast-1.0.dtd}duration")
        episodes.append((when, Episode(id=guid, title=title, published=when.isoformat(), page_url=link,
                                       audio_url=audio, duration=(duration or "").strip() or None)))
    if not episodes:
        raise NewsUnavailable("DW's feed has no episode lingua can read (it may have changed).")
    return max(episodes, key=lambda e: e[0])[1]


# ---- fetching ---------------------------------------------------------------------------------------

_robots: dict[str, tuple[float, urllib.robotparser.RobotFileParser]] = {}


def _get(url: str) -> str:
    import httpx
    r = httpx.get(url, headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT, follow_redirects=True)
    if r.status_code == 404 and url.endswith("/robots.txt"):
        return ""
    r.raise_for_status()
    return r.text


def allowed_by_robots(url: str) -> bool:
    parts = urlsplit(url)
    origin = f"{parts.scheme}://{parts.netloc}"
    cached = _robots.get(origin)
    if cached is None or time.time() - cached[0] > ROBOTS_TTL:
        rp = urllib.robotparser.RobotFileParser()
        rp.parse(_get(f"{origin}/robots.txt").splitlines())
        cached = (time.time(), rp)
        _robots[origin] = cached
    return cached[1].can_fetch(USER_AGENT, url)


def _fetch_feed() -> str:
    if not allowed_by_robots(FEED_URL):
        raise NewsUnavailable("DW's robots.txt no longer allows reading the feed, so lingua doesn't.")
    return _get(FEED_URL)


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def last_seen(settings: Settings) -> Latest | None:
    """The episode the feed showed last time, without going online."""
    cache = _dir(settings) / "latest.json"
    if cache.exists():
        try:
            return Latest.model_validate_json(cache.read_text("utf-8"))
        except ValueError:
            cache.unlink(missing_ok=True)
    return None


def latest(settings: Settings, *, refresh: bool = False, fetch=None) -> Latest:
    """The newest episode: from the cache if it is fresh, else from the feed, else the last one seen."""
    cache = _dir(settings) / "latest.json"
    seen = last_seen(settings)
    if seen and not refresh:
        age = datetime.now(UTC) - datetime.fromisoformat(seen.fetched_at)
        if age.total_seconds() < FEED_TTL:
            return seen.model_copy(update={"stale": False, "note": ""})
    try:
        episode = parse_feed((fetch or _fetch_feed)())
    except NewsUnavailable as exc:
        if seen:
            return seen.model_copy(update={"stale": True, "note": str(exc)})
        raise
    except Exception as exc:  # noqa: BLE001 - offline, DNS, timeout, HTTP error: same answer
        if seen:
            return seen.model_copy(update={"stale": True, "note": "DW couldn’t be reached; this is the last episode seen."})
        raise NewsUnavailable("DW couldn’t be reached (offline?). The link still opens the page.") from exc
    out = Latest(episode=episode, fetched_at=_now())
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(out.model_dump_json(indent=1), encoding="utf-8")
    return out


# ---- the learner's pasted text --------------------------------------------------------------------

class Reading(BaseModel):
    episode: Episode
    paragraphs: list[str]
    saved_at: str


def clean_text(text: str) -> list[str]:
    """Paragraphs from pasted text: blank lines and line breaks split, whitespace squeezed."""
    paras = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n|\r?\n", text[:MAX_TEXT])]
    return [p for p in paras if p]


def reading_path(settings: Settings, episode_id: str) -> Path:
    if not valid_id(episode_id):
        raise ValueError("bad episode id")
    return _dir(settings) / episode_id / "text.json"


def save_reading(settings: Settings, episode: Episode, text: str) -> Reading:
    paragraphs = clean_text(text)
    if sum(len(p) for p in paragraphs) < 80:
        raise ValueError("That is too short for a news text: paste the whole text from the DW page.")
    reading = Reading(episode=episode, paragraphs=paragraphs, saved_at=_now())
    path = reading_path(settings, episode.id)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(reading.model_dump(), ensure_ascii=False, indent=1), encoding="utf-8")
    return reading


def load_reading(settings: Settings, episode_id: str) -> Reading | None:
    path = reading_path(settings, episode_id)
    if not path.exists():
        return None
    try:
        return Reading.model_validate_json(path.read_text("utf-8"))
    except ValueError:
        return None
