export const DEFAULT_PLAYLIST_REVISION = "351a8a169970daf4072ac2adf699737a01d49669";

function isCommitSha(value) {
  return typeof value === "string" && /^[a-f0-9]{40}$/i.test(value);
}

function playlistPathFromRawUrl(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.hostname !== "raw.githubusercontent.com") return null;
  const pinnedPrefix = "/jiegex/jieiptv/351a8a169970daf4072ac2adf699737a01d49669/";
  if (!url.pathname.startsWith(pinnedPrefix)) return null;
  const path = url.pathname.slice(pinnedPrefix.length);
  return path && !path.split("/").some(part => part === "." || part === "..") ? path : null;
}

export function playlistCandidates(rawUrl, revision) {
  if (revision !== DEFAULT_PLAYLIST_REVISION) throw new Error("Playlist revision is not the approved immutable commit");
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
  constructor({ fetchImpl = fetch, cache = null, timeoutMs = 8000 } = {}) {
    this.fetchImpl = fetchImpl;
    this.cache = cache;
    this.timeoutMs = timeoutMs;
  }

  async resolveRevision() {
    return DEFAULT_PLAYLIST_REVISION;
  }

  async fetchPlaylist(rawUrl) {
    const revision = await this.resolveRevision();
    const failures = [];
    for (const candidate of playlistCandidates(rawUrl, revision)) {
      const startedAt = Date.now();
      const diagnostic = { source: candidate.source, status: "no-response", elapsedMs: 0, errorType: "none", phase: "request-init", errorMessage: "" };
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);
        let response;
        let body;
        try {
          // Cloudflare Workers owns the User-Agent header; setting it explicitly can
          // throw a TypeError before any network request is issued. Build a standard
          // Request and let the runtime supply its own UA.
          const requestInit = {
            method: "GET",
            headers: {
              "Accept": "audio/x-mpegurl, application/vnd.apple.mpegurl, text/plain, */*",
            },
            signal: controller.signal,
            redirect: "follow",
          };
          // Use the Workers fetch(url, init) form rather than passing a prebuilt Request.
          // This keeps request construction inside the runtime fetch boundary and follows
          // the immutable GitHub Raw/jsDelivr redirects explicitly.
          diagnostic.phase = "fetch";
          response = await this.fetchImpl(candidate.url, requestInit);
          diagnostic.status = String(response.status);
          if (response.ok) {
            diagnostic.phase = "read-body";
            body = await response.text();
          }
        } finally {
          clearTimeout(timeoutId);
        }
        if (!response.ok) {
          diagnostic.errorType = "http-status";
          diagnostic.elapsedMs = Date.now() - startedAt;
          failures.push(diagnostic);
          continue;
        }
        diagnostic.elapsedMs = Date.now() - startedAt;
        if (!isValidPlaylist(body)) {
          diagnostic.errorType = "invalid-playlist-header";
          failures.push(diagnostic);
          continue;
        }
        return { body, source: candidate.source, revision, upstreamUrl: candidate.url };
      } catch (error) {
        diagnostic.elapsedMs = Date.now() - startedAt;
        diagnostic.errorType = error instanceof Error ? error.name : "request-failed";
        diagnostic.errorMessage = (error instanceof Error ? error.message : String(error)).slice(0, 240);
        failures.push(diagnostic);
      }
    }
    const error = new Error("Pinned GitHub playlist mirrors unavailable");
    error.diagnostics = failures;
    throw error;
  }
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
