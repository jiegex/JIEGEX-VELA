#!/usr/bin/env python3
"""Apply mpv 0.40.0 compatibility edits against the pinned FFmpeg n8.0 API."""
from pathlib import Path
import subprocess
import sys

def revision(repo: Path) -> str:
    return subprocess.check_output(
        ["git", "-C", str(repo), "rev-parse", "HEAD"], text=True
    ).strip()

def exact_tag(repo: Path) -> str:
    return subprocess.check_output(
        ["git", "-C", str(repo), "describe", "--tags", "--exact-match", "HEAD"],
        text=True,
    ).strip()

def main() -> None:
    if len(sys.argv) != 5:
        raise SystemExit("usage: patch_mpv_ffmpeg8.py MPV_DIR FFMPEG_DIR MPV_SHA FFMPEG_SHA")
    mpv, ffmpeg = Path(sys.argv[1]), Path(sys.argv[2])
    expected_mpv, expected_ffmpeg = sys.argv[3:]
    actual_mpv, actual_ffmpeg = revision(mpv), revision(ffmpeg)
    if actual_mpv != expected_mpv or actual_ffmpeg != expected_ffmpeg:
        raise SystemExit(
            "Refusing compatibility patch on unpinned sources: "
            f"mpv={actual_mpv}, ffmpeg={actual_ffmpeg}"
        )
    mpv_tag, ffmpeg_tag = exact_tag(mpv), exact_tag(ffmpeg)
    if mpv_tag != "v0.40.0" or ffmpeg_tag != "n8.0":
        raise SystemExit(
            f"Unexpected upstream versions: mpv={mpv_tag!r}, FFmpeg={ffmpeg_tag!r}; "
            "expected v0.40.0 and n8.0"
        )

    source = mpv / "demux" / "demux_mkv.c"
    text = source.read_text(encoding="utf-8")
    replacements = (
        ("FF_PROFILE_ARIB_PROFILE_A", "AV_PROFILE_ARIB_PROFILE_A"),
        ("FF_PROFILE_ARIB_PROFILE_C", "AV_PROFILE_ARIB_PROFILE_C"),
        ("FF_PROFILE_UNKNOWN", "AV_PROFILE_UNKNOWN"),
    )
    for old, new in replacements:
        if old not in text:
            raise SystemExit(f"Expected upstream compatibility token missing: {old}")
        text = text.replace(old, new)
    if any(old in text for old, _ in replacements):
        raise SystemExit("Legacy FF_PROFILE_* aliases remain after patch")
    source.write_text(text, encoding="utf-8")
    print(f"Patched mpv {mpv_tag} for FFmpeg {ffmpeg_tag} ({actual_ffmpeg})")

if __name__ == "__main__":
    main()
