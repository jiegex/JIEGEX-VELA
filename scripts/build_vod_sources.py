#!/usr/bin/env python3
"""Build a safe, cookie-free catalogue of public TVBox/CMS source metadata.

Remote source files are treated as untrusted data: this script never executes
remote JavaScript, JARs, Python, shell commands, or parser extensions.
"""
from __future__ import annotations

import json
import ipaddress
from concurrent.futures import ThreadPoolExecutor
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "sources" / "vod.json"
CMS_MANIFEST = ROOT / "sources" / "cms-public.json"
TIMEOUT = 8
MAX_BYTES = 4 * 1024 * 1024
HEADERS = {
    "User-Agent": "JIEGEX-VELA-SourceHealth/1.0 (+https://github.com/jiegex/JIEGEX-VELA)",
    "Accept": "application/json,text/plain,*/*",
}
PROVIDERS = [
    ("饭太硬", "http://www.饭太硬.net/tv"),
    ("饭太硬备用", "http://fty.xxooo.cf/tv"),
    ("肥猫", "http://肥猫.net"),
    ("摸鱼儿", "http://我不是.摸鱼儿.top"),
    ("王二小", "http://tvbox.王二小放牛娃.top"),
    ("王二小新接口", "https://9280.kstore.vip/newwex.json"),
    ("动漫城配置", "https://www.yingm.cc/dm/dm.json"),
    ("俊佬配置", "http://home.jundie.top:81/top98.json"),
    ("道长配置", "https://cdn.gitmirror.com/bb/xduo/libs/master/index.json"),
    ("南风配置", "https://raw.githubusercontent.com/yoursmile66/TVBox/main/XC.json"),
    ("菜妮丝配置", "https://tv.菜妮丝.top"),
    ("HG 配置", "https://api.hgyx.vip/hgyx.json"),
    ("dxawi 配置", "https://dxawi.github.io/0/0.json"),
    ("小盒子单仓", "http://xhztv.top/xhz"),
    ("小盒子4K", "http://xhztv.top/4k.json"),
    ("香雅情配置", "https://raw.githubusercontent.com/xyq254245/xyqonlinerule/main/XYQTVBox.json"),
    ("宝盒VIP配置", "https://raw.githubusercontent.com/guot55/YGBH/main/vip2.json"),
    ("真心配置", "https://www.252035.xyz/z/FongMi.json"),
    ("高天流云配置（修正 URL）", "https://raw.githubusercontent.com/gaotianliuyun/gao/master/js.json"),
    ("分享配置", "https://raw.githubusercontent.com/maoystv/6/main/000.json"),
    ("短剧频道配置", "http://box.ufuzi.com/tv/qq/短剧频道/api.json"),
    ("东篱线路配置", "https://raw.githubusercontent.com/chitue/dongliTV/main/api.json"),
    ("嗷呜线路配置", "https://9763.kstore.vip/aowu.json"),
    ("L佬线路配置", "https://android.lushunming.qzz.io/json/index.json"),
    ("苹果CMS资源站配置", "https://pastebin.com/raw/gtbKvnE1"),
    ("星光影库配置", "https://xkykmovie.com/api/tvbox/config"),
    ("游魂多仓", "https://www.iyouhun.com/tv/dc"),
    ("游魂多仓备用", "https://www.iyouhun.com/tv/yh"),
    ("潇洒单仓", "https://9877.kstore.space/AnotherDS/api.json"),
    ("小盒子多仓", "http://xhztv.top/dc/"),
    ("小盒子多仓备用", "http://xhztv.top/DC.txt"),
    ("拾光多仓", "http://xmbjm.fh4u.org/dc.txt"),
]


def is_spider_guard(item: Any) -> bool:
    if not isinstance(item, dict):
        return False
    api = str(item.get("api") or "")
    source_type = str(item.get("type") or "").lower()
    return source_type == "3" or bool(re.fullmatch(r"csp_[A-Za-z0-9_]*Guard", api))


def collect_excluded_sources(payload: Any) -> list[dict[str, Any]]:
    candidates: list[Any] = []
    if isinstance(payload, dict):
        for key in ("sites", "sources", "source", "providers", "data"):
            value = payload.get(key)
            if isinstance(value, list):
                candidates.extend(value)
            elif isinstance(value, dict):
                candidates.extend(value.values())
    elif isinstance(payload, list):
        candidates.extend(payload)
    excluded = []
    for item in candidates:
        if not is_spider_guard(item):
            continue
        excluded.append({
            "key": str(item.get("key") or "")[:120],
            "name": str(item.get("name") or "")[:120],
            "api": str(item.get("api") or "")[:160],
            "type": str(item.get("type") or ""),
            "requires_spider_jar": True,
            "disabled_by_default": True,
        })
    return excluded


def is_http_url(value: Any, base_url: str = "") -> bool:
    if not isinstance(value, str) or not value.strip():
        return False
    candidate = urllib.parse.urljoin(base_url, value.strip())
    return urllib.parse.urlsplit(candidate).scheme.lower() in ("http", "https") and bool(
        urllib.parse.urlsplit(candidate).netloc
    )


def cookie_required(item: dict[str, Any]) -> bool:
    cookie = item.get("cookie")
    if isinstance(cookie, str) and cookie.strip():
        return True
    if isinstance(cookie, (dict, list)) and cookie:
        return True
    headers = item.get("header") or item.get("headers")
    if isinstance(headers, dict):
        sensitive = {"cookie", "authorization", "proxy-authorization", "x-api-key", "token", "auth"}
        if any(str(key).strip().lower() in sensitive for key in headers):
            return True
    return bool(item.get("requiresCookie") or item.get("requires_cookie") or item.get("loginRequired") or item.get("requiresAuth"))


def is_safe_public_api_url(value: Any, base_url: str = "") -> bool:
    if not is_http_url(value, base_url):
        return False
    parsed = urllib.parse.urlsplit(urllib.parse.urljoin(base_url, str(value).strip()))
    if parsed.username or parsed.password or not parsed.hostname:
        return False
    host = parsed.hostname.rstrip(".").lower()
    if host in {"localhost", "localhost.localdomain"} or host.endswith((".localhost", ".local", ".internal", ".lan", ".home.arpa")):
        return False
    try:
        address = ipaddress.ip_address(host)
        if not address.is_global:
            return False
    except ValueError:
        pass
    sensitive = {"token", "access_token", "auth", "key", "api_key", "apikey", "password", "pwd", "cookie", "session"}
    return not any(key.lower() in sensitive for key, _ in urllib.parse.parse_qsl(parsed.query, keep_blank_values=True))


class SafePublicRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not is_safe_public_api_url(newurl):
            raise urllib.error.URLError("redirect target is not a public HTTP(S) URL")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


SAFE_PUBLIC_OPENER = urllib.request.build_opener(SafePublicRedirectHandler)


def source_grade(record: dict[str, Any]) -> tuple[str, str]:
    """A requires a real first frame; B is byte-readable backup only."""
    if record.get("firstFrameStatus") == "verified" and record.get("samplePlaybackStatus") == "first-frame-verified":
        return "A", "real-first-frame-verified"
    if record.get("verified") is True:
        return "B", "media-byte-range-readable; first-frame-not-tested"
    http_status = int(record.get("httpStatus") or 0)
    unreachable = record.get("configStatus") == "unreachable" or record.get("status") == "unavailable"
    if (unreachable or record.get("url")) and http_status in (404, 410):
        return "D", "endpoint-returned-404-or-410"
    if record.get("requires_spider_jar"):
        return "C", "requires-disabled-spider-or-jar"
    if record.get("mediaSampleStatus") == "byte-range-readable":
        return "B", "metadata-and-media-byte-range-readable; first-frame-not-tested"
    if int(record.get("mediaReadableSites") or 0) > 0:
        return "B", "at-least-one-media-byte-sample-readable; first-frame-not-tested"
    return "C", "reachable-but-incomplete-or-media-unverified"


def finalize_grade(record: dict[str, Any]) -> dict[str, Any]:
    grade, reason = source_grade(record)
    record["grade"] = grade
    record["gradeReason"] = reason
    checks = record.get("samplePlaybackChecks")
    if isinstance(checks, list):
        for check in checks:
            if not isinstance(check, dict):
                continue
            status = int(check.get("httpStatus") or 0)
            check["grade"] = "B" if check.get("verified") else ("D" if status in (404, 410) else "C")
            check["gradeReason"] = (
                "media-byte-range-readable" if check.get("verified")
                else ("sample-url-returned-404-or-410" if status in (404, 410) else "sample-not-readable-or-blocked")
            )
    return record


def normalize_site(item: Any, base_url: str) -> dict[str, Any] | None:
    if not isinstance(item, dict) or item.get("disabled") is True or item.get("enabled") is False:
        return None
    if cookie_required(item) or item.get("jar") or item.get("spider"):
        return None
    # Only standard declarative CMS/JSON APIs are usable by the native client.
    # TVBox type=3/CSP entries require executable plugin code and are not direct sources.
    source_type = str(item.get("type") or "1").lower()
    if source_type not in ("0", "1", "cms", "json", "api"):
        return None
    api = item.get("api") or item.get("url") or item.get("source")
    if not is_safe_public_api_url(api, base_url):
        return None
    api = urllib.parse.urljoin(base_url, str(api).strip())
    name = str(item.get("name") or item.get("key") or item.get("title") or "未命名影视源").strip()
    if not name:
        name = "未命名影视源"
    # Keep only declarative, non-secret fields. Never forward cookies, tokens or scripts.
    result: dict[str, Any] = {
        "name": name[:100],
        "api": api,
        "type": source_type[:24],
        "searchable": bool(item.get("searchable", True)),
        "quickSearch": bool(item.get("quickSearch", item.get("quick_search", True))),
        "filterable": bool(item.get("filterable", True)),
        "cookieFree": True,
    }
    return result


def count_excluded_plugins(payload: Any) -> int:
    candidates: list[Any] = []
    if isinstance(payload, dict):
        for key in ("sites", "sources", "source", "providers", "data"):
            value = payload.get(key)
            if isinstance(value, list):
                candidates.extend(value)
            elif isinstance(value, dict):
                candidates.extend(value.values())
    elif isinstance(payload, list):
        candidates.extend(payload)
    return sum(
        1 for item in candidates
        if isinstance(item, dict) and (
            cookie_required(item)
            or bool(item.get("jar") or item.get("spider"))
            or str(item.get("type") or "1").lower() not in ("0", "1", "cms", "json", "api")
        )
    )


def collect_sites(payload: Any, base_url: str) -> list[dict[str, Any]]:
    candidates: list[Any] = []
    if isinstance(payload, dict):
        for key in ("sites", "sources", "source", "providers", "data"):
            value = payload.get(key)
            if isinstance(value, list):
                candidates.extend(value)
            elif isinstance(value, dict):
                candidates.extend(value.values())
    elif isinstance(payload, list):
        candidates.extend(payload)
    normalized = [normalize_site(item, base_url) for item in candidates]
    unique: dict[str, dict[str, Any]] = {}
    for item in normalized:
        if item:
            unique.setdefault(item["api"], item)
    return list(unique.values())


def fetch(url: str) -> tuple[int, str, Any, int]:
    started = time.monotonic()
    request = urllib.request.Request(url, headers=HEADERS)
    if not is_safe_public_api_url(url):
        return 0, "", None, 0
    try:
        with SAFE_PUBLIC_OPENER.open(request, timeout=TIMEOUT) as response:
            status = int(response.status)
            content_type = response.headers.get("Content-Type", "")
            body = response.read(MAX_BYTES + 1)
            if len(body) > MAX_BYTES:
                body = body[:MAX_BYTES]
            elapsed = int((time.monotonic() - started) * 1000)
            parsed: Any = None
            if "json" in content_type.lower() or body.lstrip().startswith((b"{", b"[")):
                try:
                    parsed = json.loads(body.decode("utf-8-sig"))
                except (UnicodeDecodeError, json.JSONDecodeError):
                    parsed = None
            return status, content_type, parsed, elapsed
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        return 0, "", None, int((time.monotonic() - started) * 1000)


def extract_cms_play_urls(rows: list[dict[str, Any]]) -> list[str]:
    candidates: list[str] = []
    for row in rows:
        play_data = str(row.get("vod_play_url") or "")
        for raw in re.split(r"[$#|]+", play_data):
            candidate = raw.strip()
            if "$" in candidate:
                candidate = candidate.rsplit("$", 1)[-1].strip()
            if is_http_url(candidate) and candidate not in candidates:
                candidates.append(candidate)
    return candidates


def cms_category_rows(payload: Any) -> list[dict[str, Any]]:
    if not isinstance(payload, dict):
        return []
    data = payload.get("data") if isinstance(payload.get("data"), dict) else {}
    for value in (payload.get("class"), payload.get("class_list"), data.get("class"), data.get("class_list"), payload.get("categories")):
        if isinstance(value, list):
            return [row for row in value if isinstance(row, dict)]
        if isinstance(value, dict) and isinstance(value.get("list"), list):
            return [row for row in value["list"] if isinstance(row, dict)]
    return []


def probe_cms_site(site: dict[str, Any]) -> tuple[dict[str, Any], int]:
    """Keep every safe candidate and record exactly how far verification progressed."""
    api = site["api"]
    started = time.monotonic()
    checked = dict(site)
    checked.update({
        "status": "candidate",
        "configStatus": "unverified",
        "samplePlaybackStatus": "not-tested",
        "mediaSampleStatus": "not-tested",
        "firstFrameStatus": "not-tested",
        "verificationStatus": "candidate-unverified",
        "categoryStatus": "not-tested",
        "categoryCount": 0,
        "detailStatus": "not-tested",
        "playbackUrlStatus": "not-tested",
        "httpStatus": None,
        "samplePlaybackChecks": [],
    })
    status, content_type, payload, elapsed = fetch(cms_api_url(api, ac="list"))
    checked["httpStatus"] = status or None
    checked["contentType"] = content_type[:100]
    checked["responseMs"] = elapsed
    checked["configStatus"] = "reachable" if 200 <= status < 400 else "unreachable"
    if not (200 <= status < 300 and isinstance(payload, dict)):
        checked["verificationStatus"] = "list-unavailable-or-invalid"
        return finalize_grade(checked), elapsed

    categories = cms_category_rows(payload)
    checked["categoryCount"] = len(categories)
    checked["categoryStatus"] = "readable" if categories else "not-exposed"
    rows = cms_rows(payload)
    if not rows:
        checked["verificationStatus"] = "list-empty"
        return finalize_grade(checked), elapsed
    vod_id = str(rows[0].get("vod_id") or rows[0].get("id") or "").strip()
    if not vod_id:
        checked["verificationStatus"] = "sample-missing-vod-id"
        return finalize_grade(checked), elapsed

    detail_status, _, detail_payload, detail_elapsed = fetch(cms_api_url(api, ac="detail", ids=vod_id))
    if not (200 <= detail_status < 300 and isinstance(detail_payload, dict)):
        checked["detailStatus"] = "unavailable"
        checked["verificationStatus"] = "detail-unavailable-or-invalid"
        checked["responseMs"] = elapsed + detail_elapsed
        return finalize_grade(checked), elapsed + detail_elapsed
    detail_rows = cms_rows(detail_payload)
    if not detail_rows:
        checked["detailStatus"] = "empty"
        checked["verificationStatus"] = "detail-empty"
        checked["responseMs"] = elapsed + detail_elapsed
        return finalize_grade(checked), elapsed + detail_elapsed

    checked["detailStatus"] = "readable"
    candidates = extract_cms_play_urls(detail_rows)
    checked["playbackUrlStatus"] = "present" if candidates else "absent"
    if not candidates:
        checked["verificationStatus"] = "detail-has-no-playback-url"
        checked["responseMs"] = elapsed + detail_elapsed
        return finalize_grade(checked), elapsed + detail_elapsed

    checks = [probe_media_url(url) for url in candidates[:3]]
    total_ms = int((time.monotonic() - started) * 1000)
    checked["samplePlaybackChecks"] = checks
    checked["responseMs"] = total_ms
    checked["sampleTitle"] = str(detail_rows[0].get("vod_name") or "")[:120]
    if any(check.get("verified") for check in checks):
        checked["status"] = "online"
        checked["mediaSampleStatus"] = "byte-range-readable"
        checked["verificationStatus"] = "media-sample-readable"
        # A byte-range probe is not a decoder/first-frame test. Never promote it to playable.
        checked["samplePlaybackStatus"] = "not-tested"
        checked["firstFrameStatus"] = "not-tested"
    else:
        checked["mediaSampleStatus"] = "not-readable"
        checked["verificationStatus"] = "media-sample-not-readable"
    return finalize_grade(checked), total_ms



def cms_api_url(api: str, **query: str) -> str:
    separator = "&" if "?" in api else "?"
    return api + separator + urllib.parse.urlencode(query)


def cms_rows(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, dict):
        for key in ("list", "data", "vod"):
            value = payload.get(key)
            if isinstance(value, list):
                return [row for row in value if isinstance(row, dict)]
            if isinstance(value, dict):
                nested = value.get("list") or value.get("vod")
                if isinstance(nested, list):
                    return [row for row in nested if isinstance(row, dict)]
    return []


def probe_media_url(url: str) -> dict[str, Any]:
    """Probe a small byte range; this is a sample check, never a guarantee for every title."""
    started = time.monotonic()
    if not is_safe_public_api_url(url):
        return {"url": url, "httpStatus": 0, "verified": False, "error": "non-public URL blocked"}
    request = urllib.request.Request(url, headers={**HEADERS, "Range": "bytes=0-4095"}, method="GET")
    try:
        with SAFE_PUBLIC_OPENER.open(request, timeout=TIMEOUT) as response:
            status = int(response.status)
            content_type = response.headers.get("Content-Type", "").lower()
            sample = response.read(4096)
            path = urllib.parse.urlsplit(url).path.lower()
            if path.endswith(".m3u8") or "mpegurl" in content_type:
                valid = sample.lstrip().startswith(b"#EXTM3U")
            elif path.endswith((".mp4", ".m4v", ".mov")) or "video/mp4" in content_type:
                valid = b"ftyp" in sample[:128] or "video/" in content_type
            elif path.endswith(".ts") or "mp2t" in content_type:
                valid = bool(sample) and (sample[0] == 0x47 or (len(sample) > 188 and sample[188] == 0x47))
            else:
                valid = status in (200, 206) and bool(sample) and "text/html" not in content_type
            return finalize_grade({"url": url, "httpStatus": status, "contentType": content_type[:100],
                    "sampleBytes": len(sample), "verified": status in (200, 206) and valid,
                    "responseMs": int((time.monotonic() - started) * 1000)})
    except urllib.error.HTTPError as error:
        return finalize_grade({"url": url, "httpStatus": int(error.code or 0), "verified": False, "error": str(error)[:200]})
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as error:
        return finalize_grade({"url": url, "httpStatus": 0, "verified": False, "error": str(error)[:200]})


def probe_public_cms(entry: Any) -> dict[str, Any] | None:
    if not isinstance(entry, dict):
        return None
    name = str(entry.get("name") or "").strip()[:100]
    api = str(entry.get("api") or "").strip()
    parsed = urllib.parse.urlsplit(api)
    if not name or not is_safe_public_api_url(api):
        return None
    if parsed.username or parsed.password or parsed.fragment:
        return None
    if not re.search(r"/api\.php/provide/vod/?$", parsed.path, re.IGNORECASE):
        return None
    status, content_type, payload, elapsed = fetch(cms_api_url(api, ac="list"))
    rows = cms_rows(payload)
    record: dict[str, Any] = {
        "name": name, "api": api,
        "status": "online" if 200 <= status < 400 and isinstance(payload, (dict, list)) else "unavailable",
        "httpStatus": status or None, "responseMs": elapsed, "contentType": content_type[:100],
        "cookieFree": True, "protocol": "MacCMS JSON API",
        "categoryStatus": "not-tested", "categoryCount": 0, "detailStatus": "not-tested", "playbackUrlStatus": "not-tested",
        "samplePlaybackStatus": "not-tested", "mediaSampleStatus": "not-tested", "firstFrameStatus": "not-tested", "samplePlaybackChecks": [],
    }
    categories = cms_category_rows(payload)
    record["categoryCount"] = len(categories)
    record["categoryStatus"] = "readable" if categories else "not-exposed"
    if not rows:
        record["note"] = "API list returned no sample items; playback has not been verified."
        return finalize_grade(record)
    vod_id = str(rows[0].get("vod_id") or rows[0].get("id") or "").strip()
    if not vod_id:
        record["note"] = "API list is reachable but contains no usable vod_id."
        return finalize_grade(record)
    detail_status, _, detail_payload, _ = fetch(cms_api_url(api, ac="detail", ids=vod_id))
    detail_rows = cms_rows(detail_payload)
    if not (200 <= detail_status < 400 and detail_rows):
        record["detailStatus"] = "unavailable"
        record["note"] = "API list works, but detail endpoint could not be verified."
        return finalize_grade(record)
    record["detailStatus"] = "readable"
    play_data = str(detail_rows[0].get("vod_play_url") or "")
    candidates = extract_cms_play_urls(detail_rows)
    record["playbackUrlStatus"] = "present" if candidates else "absent"
    checks = [probe_media_url(url) for url in candidates[:3]]
    record["samplePlaybackChecks"] = checks
    record["mediaSampleStatus"] = "byte-range-readable" if any(c.get("verified") for c in checks) else "not-readable"
    record["samplePlaybackStatus"] = "not-tested"
    record["firstFrameStatus"] = "not-tested"
    record["verificationStatus"] = "media-sample-readable" if record["mediaSampleStatus"] == "byte-range-readable" else "media-sample-not-readable"
    record["note"] = "Only sampled media URLs were probed; this does not guarantee every title or device can play."
    return finalize_grade(record)


def load_public_cms_manifest() -> list[Any]:
    try:
        manifest = json.loads(CMS_MANIFEST.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    providers = manifest.get("providers", []) if isinstance(manifest, dict) else []
    return providers if isinstance(providers, list) else []


def build() -> dict[str, Any]:
    previous: dict[str, Any] = {}
    if OUTPUT.exists():
        try:
            previous = json.loads(OUTPUT.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            previous = {}

    providers: list[dict[str, Any]] = []
    for name, url in PROVIDERS:
        status, content_type, payload, elapsed = fetch(url)
        candidates = collect_sites(payload, url) if payload is not None else []
        excluded_sources = collect_excluded_sources(payload) if payload is not None else []
        # Probe up to 50 standard CMS APIs; retain unverified candidates separately from playable defaults.
        with ThreadPoolExecutor(max_workers=8) as pool:
            probed = list(pool.map(probe_cms_site, candidates[:50]))
        candidate_records = [site for site, _ in probed]
        sites = [site for site in candidate_records if site.get("mediaSampleStatus") == "byte-range-readable"]
        untested = [
            {**site, "status": "candidate", "configStatus": "not-tested",
             "samplePlaybackStatus": "not-tested", "mediaSampleStatus": "not-tested", "firstFrameStatus": "not-tested", "verificationStatus": "not-tested",
             "disabled_by_default": True, "grade": "C", "gradeReason": "not-probed"}
            for site in candidates[len(probed):]
        ]
        record: dict[str, Any] = {
            "name": name,
            "configUrl": url,
            "status": ("requires_spider_jar" if excluded_sources and not candidates
                       else "online" if 200 <= status < 400 else "unavailable"),
            "configStatus": "reachable" if 200 <= status < 400 else "unreachable",
            "samplePlaybackStatus": "not-tested",
            "mediaSampleStatus": "byte-range-readable" if sites else "not-tested",
            "firstFrameStatus": "not-tested",
            "disabled_by_default": True,
            "requires_spider_jar": bool(excluded_sources and not candidates),
            "excludedSources": excluded_sources,
            "httpStatus": status or None,
            "responseMs": elapsed,
            "contentType": content_type[:100],
            "candidateSites": len(candidates),
            "testedSites": len(probed),
            "verifiedSites": 0,
            "mediaReadableSites": len(sites),
            "categoryReadableSites": sum(1 for site in candidate_records if site.get("categoryStatus") == "readable"),
            "detailReadableSites": sum(1 for site in candidate_records if site.get("detailStatus") == "readable"),
            "playbackUrlSites": sum(1 for site in candidate_records if site.get("playbackUrlStatus") == "present"),
            "unverifiedSites": sum(1 for site in candidate_records if site.get("mediaSampleStatus") != "byte-range-readable"),
            "interfaceUnreachableSites": sum(1 for site in candidate_records if site.get("configStatus") == "unreachable"),
            "deadSites": None,
            "untestedSites": len(untested),
            "cookieFreeSites": len(sites),
            "excludedPluginOrCookieSources": count_excluded_plugins(payload),
            "candidatePool": candidate_records + untested,
            "sites": sites,
        }
        # Preserve stale last-known-good records for inspection, but never promote them as current defaults.
        if status == 0:
            old = next((p for p in previous.get("providers", []) if p.get("configUrl") == url), None)
            if old and old.get("sites"):
                record["lastKnownGoodSites"] = [
                    {**site, "status": "stale", "samplePlaybackStatus": "not-tested", "mediaSampleStatus": "stale-last-known-good",
                     "firstFrameStatus": "not-tested", "verificationStatus": "stale-last-known-good", "disabled_by_default": True, "grade": "C", "gradeReason": "stale-last-known-good"}
                    for site in old["sites"]
                ]
                record["lastKnownGood"] = True
        providers.append(finalize_grade(record))

    public_cms = [record for entry in load_public_cms_manifest() if (record := probe_public_cms(entry)) is not None]

    return {
        "schemaVersion": 1,
        "updatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "probeEnvironment": {
            "kind": "github-hosted-runner",
            "region": "not-assumed",
            "firstFrameTesting": "not-performed; requires real player/device verification",
            "networkIdentity": "not-collected",
        },
        "policy": {
            "defaultMode": "smart",
            "cookieRequiredSources": "excluded",
            "remoteCodeExecution": "disabled",
            "note": "Source metadata only. type=3/csp_*Guard entries require a local spider JAR and are disabled by default; offline providers are never default candidates. No parser endpoints or secrets are exported.",
        },
        "providers": providers,
        "publicCmsApis": public_cms,
    }


if __name__ == "__main__":
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    document = build()
    OUTPUT.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    total = sum(provider["mediaReadableSites"] for provider in document["providers"])
    reachable = sum(provider["configStatus"] == "reachable" for provider in document["providers"])
    candidates = sum(provider["candidateSites"] for provider in document["providers"])
    print(f"provider configs reachable={reachable}/{len(PROVIDERS)}, candidates={candidates}, media byte-samples readable={total}, real first-frames verified=0")
