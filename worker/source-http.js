const REVISION_API = "https://api.github.com/repos/jiegex/jieiptv/commits/main";
export const DEFAULT_PLAYLIST_REVISION = "d26bccf8d9227aeccc2e07902c0dc413c85b877d";
const RAW_PREFIX = "https://raw.githubusercontent.com/jiegex/jieiptv/main/";
const REVISION_CACHE_KEY = new Request("https://velatv.jiegex.workers.dev/__vela-source-revision", { method: "GET" });

function isCommitSha(value) {
  return typeof value === "string" && /^[a-f0-9]{40}$/i.test(value);
}

function playlistPathFromRawUrl(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.hostname !== "raw.githubusercontent.com") return null;
  if (!url.pathname.startsWith("/jiegex/jieiptv/main/")) return null;
  const path = url.pathname.slice("/jiegex/jieiptv/main/".length);
  return path && !path.split("/").some(part => part === "." || part === "..") ? path : null;
}

export function playlistCandidates(rawUrl, revision) {
  if (!isCommitSha(revision)) throw new Error("Invalid upstream playlist revision");
  const path = playlistPathFromRawUrl(rawUrl);
  if (!path) throw new Error("Playlist upstream is outside the audited GitHub repository");
  return [
    { url: `https://raw.githubusercontent.com/jiegex/jieiptv/${revision}/${path}`, source: "github-raw" },
    { url: `https://cdn.jsdelivr.net/gh/jiegex/jieiptv@${revision}/${path}`, source: "jsdelivr" },
  ];
}

function isValidPlaylist(text) {
  return typeof text === "string" && text.trimStart().startsWith("#EXTM3U");
}

/**
 * Fetches both mirrors at one immutable Git commit. The Worker endpoint itself is
 * the public proxy; stale edge cache is the final proxy fallback, not a third-party CORS proxy.
 */
export class SourceHttp {
  constructor({ fetchImpl = fetch, cache = null, timeoutMs = 8000, fallbackRevision = DEFAULT_PLAYLIST_REVISION } = {}) {
    this.fetchImpl = fetchImpl;
    this.cache = cache;
    this.timeoutMs = timeoutMs;
    this.fallbackRevision = isCommitSha(fallbackRevision) ? fallbackRevision : DEFAULT_PLAYLIST_REVISION;
  }

  async resolveRevision() {
    if (this.cache) {
      try {
        const cached = await this.cache.match(REVISION_CACHE_KEY);
        if (cached) {
          const value = await cached.json();
          if (isCommitSha(value?.sha)) return value.sha;
        }
      } catch {}
    }

    try {
      const response = await this.fetchImpl(REVISION_API, {
        method: "GET",
        headers: {
          "Accept": "application/vnd.github+json",
          "User-Agent": "JIEGEX-VELA-Worker/1.0",
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) throw new Error("GitHub revision lookup HTTP " + response.status);
      const payload = await response.json();
      if (!isCommitSha(payload?.sha)) throw new Error("GitHub returned an invalid playlist revision");
      if (this.cache) {
        try {
          await this.cache.put(REVISION_CACHE_KEY, Response.json({ sha: payload.sha }, {
            headers: { "Cache-Control": "public, max-age=60" },
          }));
        } catch {}
      }
      return payload.sha;
    } catch {
      return this.fallbackRevision;
    }
  }

  async fetchPlaylist(rawUrl) {
    const revision = await this.resolveRevision();
    const failures = [];
    for (const candidate of playlistCandidates(rawUrl, revision)) {
      try {
        const response = await this.fetchImpl(candidate.url, {
          method: "GET",
          headers: {
            "User-Agent": "JIEGEX-VELA-Worker/1.0",
            "Accept": "audio/x-mpegurl, application/vnd.apple.mpegurl, text/plain, */*",
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (!response.ok) {
          failures.push(candidate.source + ":HTTP " + response.status);
          continue;
        }
        const body = await response.text();
        if (!isValidPlaylist(body)) {
          failures.push(candidate.source + ":invalid-playlist");
          continue;
        }
        return { body, source: candidate.source, revision, upstreamUrl: candidate.url };
      } catch (error) {
        failures.push(candidate.source + ":" + (error instanceof Error ? error.name : "request-failed"));
      }
    }
    throw new Error("Pinned GitHub playlist mirrors unavailable (" + failures.join(",") + ")");
  }
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
