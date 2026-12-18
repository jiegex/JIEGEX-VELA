#!/usr/bin/env python3
"""Fail CI when the Wrangler target drifts from the Cloudflare VELA Worker."""
import json
from pathlib import Path

EXPECTED_WORKER_NAME = "vela"
CONFIG = Path(__file__).resolve().parents[1] / "wrangler.jsonc"

def main() -> None:
    config = json.loads(CONFIG.read_text(encoding="utf-8"))
    actual = config.get("name")
    if actual != EXPECTED_WORKER_NAME:
        raise SystemExit(
            f"Cloudflare Worker name mismatch: wrangler.jsonc has {actual!r}; "
            f"expected deployed Worker {EXPECTED_WORKER_NAME!r}. "
            "Update this contract only after verifying the Cloudflare target."
        )
    print(f"Cloudflare Worker name contract passed: {actual}")

if __name__ == "__main__":
    main()
