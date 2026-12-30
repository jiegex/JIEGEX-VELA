import { SourceHttp, sha256Hex } from "./source-http.js";
import { LIVE_PLAYLIST_BASELINE } from "./live-playlist-baseline.js";
import { SPORTS_PLAYLIST_BASELINE } from "./sports-playlist-baseline.js";

const LIVE = "https://raw.githubusercontent.com/jiegex/jieiptv/351a8a169970daf4072ac2adf699737a01d49669/JIEGEX-IPTV.m3u";
const SPORTS = "https://raw.githubusercontent.com/jiegex/jieiptv/351a8a169970daf4072ac2adf699737a01d49669/VELA-SPORTS.m3u";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Range",
  "Access-Control-Max-Age": "86400",
  "Access-Control-Expose-Headers": "X-VELA-Worker-Version, X-VELA-Source, X-VELA-Upstream-Revision, X-VELA-Content-SHA256, X-VELA-Proxy, X-VELA-Distribution-Revision, X-VELA-Stale, X-VELA-Asset-ETag, X-Upstream-Raw-Status, X-Upstream-Raw-Ms, X-Upstream-Raw-Error, X-Upstream-Raw-Phase, X-Upstream-Raw-Detail, X-Upstream-Jsdelivr-Status, X-Upstream-Jsdelivr-Ms, X-Upstream-Jsdelivr-Error, X-Upstream-Jsdelivr-Phase, X-Upstream-Jsdelivr-Detail",
};

function workerVersion(env) {
  return env?.CF_VERSION_METADATA?.id || "unavailable";
}

function distributionRevision(env) {
  return env?.VELA_DISTRIBUTION_REVISION || "unversioned";
}

function withWorkerVersion(response, env) {
  const headers = new Headers(response.headers);
  headers.set("X-VELA-Worker-Version", workerVersion(env));
  headers.set("X-VELA-Distribution-Revision", distributionRevision(env));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function withHeaders(response, contentType = response.headers.get("Content-Type") || "application/json; charset=utf-8", env = null) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS)) headers.set(key, value);
  headers.set("Content-Type", contentType);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-VELA-Worker-Version", workerVersion(env));
  headers.set("X-VELA-Distribution-Revision", distributionRevision(env));
  headers.set("Cache-Control", "public, max-age=300");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function textError(message, status, contentType = "text/plain; charset=utf-8") {
  return new Response(message, { status, headers: { ...CORS, "Content-Type": contentType } });
}

function oauthError(message, status) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      ...CORS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, private",
      "Pragma": "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function oauthJson(response) {
  const headers = new Headers(CORS);
  headers.set("Content-Type", response.headers.get("Content-Type") || "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store, private");
  headers.set("Pragma", "no-cache");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}



const YT_CATEGORIES = Object.freeze({ popular: "popular videos", classic: "classic film and television", documentary: "documentary", music: "live music performance" });
const YT_ORIGINS = new Set(["https://vela.jiegex.workers.dev"]);
function ytJson(request, data, status = 200) {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Pragma": "no-cache", "X-Content-Type-Options": "nosniff", "Vary": "Origin" });
  const origin = request.headers.get("Origin");
  if (origin && YT_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Accept, Content-Type");
    headers.set("Access-Control-Max-Age", "600");
  }
  return new Response(data == null ? null : JSON.stringify(data), { status, headers });
}
function ytError(request, status, code, message) { return ytJson(request, { error: { code, message } }, status); }
function ytClean(value, max = 300) { return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : ""; }
function ytThumb(value) {
  if (typeof value !== "string" || value.length > 2048) return "";
  try { const u = new URL(value); return u.protocol === "https:" && ["i.ytimg.com", "yt3.ggpht.com"].includes(u.hostname) && !u.username && !u.password ? u.href : ""; } catch { return ""; }
}
async function handleYouTubePublicSearch(request, env) {
  const origin = request.headers.get("Origin");
  if (origin && !YT_ORIGINS.has(origin)) return ytError(request, 403, "originDenied", "Origin is not allowed.");
  if (request.method === "OPTIONS") return origin ? ytJson(request, null, 204) : ytError(request, 403, "originDenied", "Trusted Origin required.");
  if (request.method !== "GET") return ytError(request, 405, "invalidRequest", "Only GET is supported.");
  const url = new URL(request.url), allowed = new Set(["q", "category", "pageToken"]);
  for (const key of url.searchParams.keys()) if (!allowed.has(key)) return ytError(request, 400, "invalidRequest", "Unknown query parameter.");
  if (["q", "category", "pageToken"].some(key => url.searchParams.getAll(key).length > 1)) return ytError(request, 400, "invalidRequest", "Duplicate query parameter.");
  const rawQ = url.searchParams.get("q"), q = rawQ == null ? "" : rawQ.trim();
  const category = url.searchParams.get("category") || "popular", pageToken = url.searchParams.get("pageToken") || "";
  if (q.length > 100 || /[\u0000-\u001f\u007f]/.test(q)) return ytError(request, 400, "invalidRequest", "q must be at most 100 printable characters.");
  if (!q && !Object.hasOwn(YT_CATEGORIES, category)) return ytError(request, 400, "invalidRequest", "Unsupported category.");
  if (pageToken.length > 2048 || /[\u0000-\u001f\u007f]/.test(pageToken)) return ytError(request, 400, "invalidRequest", "Invalid pageToken.");
  const key = env?.YOUTUBE_DATA_API_KEY;
  if (typeof key !== "string" || !key.trim()) return ytError(request, 503, "notConfigured", "Public YouTube search is not configured.");
  const limiter = env?.YOUTUBE_PUBLIC_LIMITER, ip = request.headers.get("CF-Connecting-IP");
  if (!limiter || typeof limiter.limit !== "function" || !ip) return ytError(request, 503, "networkUnavailable", "Public search protection is unavailable.");
  try {
    const limited = await limiter.limit({ key: ip });
    if (!limited || limited.success !== true) return ytError(request, 429, "quotaExceeded", "Public search rate limit exceeded.");
  } catch { return ytError(request, 503, "networkUnavailable", "Public search protection is unavailable."); }
  const target = new URL("https://www.googleapis.com/youtube/v3/search");
  target.searchParams.set("part", "snippet"); target.searchParams.set("type", "video"); target.searchParams.set("maxResults", "12");
  target.searchParams.set("q", q || YT_CATEGORIES[category]); if (pageToken) target.searchParams.set("pageToken", pageToken); target.searchParams.set("key", key);
  let upstream;
  try { upstream = await fetch(target.href, { headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(8000) }); }
  catch { return ytError(request, 504, "networkUnavailable", "YouTube search is temporarily unreachable."); }
  let body; try { body = await upstream.json(); } catch { body = null; }
  if (!upstream.ok) {
    const reasons = body?.error?.errors?.map(item => ytClean(item?.reason, 80)) || [], statusText = ytClean(body?.error?.status, 80);
    if (upstream.status === 429 || reasons.includes("quotaExceeded") || statusText === "RESOURCE_EXHAUSTED") return ytError(request, 429, "quotaExceeded", "YouTube public API quota is exhausted.");
    if ([400, 401].includes(upstream.status) && (reasons.some(reason => /keyInvalid|invalidKey|keyExpired|ipRefererBlocked/i.test(reason)) || /API_KEY_INVALID|UNAUTHENTICATED/.test(statusText))) return ytError(request, 503, "keyInvalid", "YouTube API key is invalid or restricted.");
    if (upstream.status === 403) return ytError(request, 403, "permissionDenied", "YouTube API access is not permitted.");
    if (upstream.status >= 500) return ytError(request, 504, "networkUnavailable", "YouTube search is temporarily unavailable.");
    return ytError(request, 502, "upstreamError", "YouTube returned an unexpected response.");
  }
  const items = (Array.isArray(body?.items) ? body.items : []).slice(0, 12).map(item => {
    const videoId = ytClean(item?.id?.videoId, 32);
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
    const snippet = item?.snippet || {}, thumbs = snippet.thumbnails || {};
    return { videoId, title: ytClean(snippet.title), channelName: ytClean(snippet.channelTitle, 160), thumbnail: ytThumb(thumbs.high?.url || thumbs.medium?.url || thumbs.default?.url), duration: null, officialUrl: "https://www.youtube.com/watch?v=" + videoId };
  }).filter(item => item && item.title);
  const nextPageToken = typeof body?.nextPageToken === "string" && body.nextPageToken.length <= 2048 ? body.nextPageToken.replace(/[\u0000-\u001f\u007f]/g, "") : "";
  return ytJson(request, { items, nextPageToken });
}

const VOD_UPSTREAMS = Object.freeze({
  "360": "https://360zy.com/api.php/seaxml/vod/",
  "modu": "https://caiji.moduapi.cc/api.php/provide/vod/",
  "ruyi": "https://cj.rycjapi.com/api.php/provide/vod/",
  "360cms": "https://360zy.com/api.php/provide/vod/",
  "ck": "https://ckzy.me/api.php/provide/vod/",
  "mdzy": "https://www.mdzyapi.com/api.php/provide/vod/",
});

function vodProxyError(message, status, details = {}) {
  return new Response(JSON.stringify({ error: message, ...details }), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function handleVodSource(request, url, sourceId) {
  const upstreamBase = VOD_UPSTREAMS[sourceId];
  if (!upstreamBase || url.pathname !== "/vod-source/" + sourceId) return vodProxyError("VOD source not found", 404);
  const allowed = new Set(["ac", "pg", "t", "ids", "wd", "h", "year"]);
  for (const key of url.searchParams.keys()) {
    if (!allowed.has(key)) return vodProxyError("Unsupported VOD query parameter", 400);
  }
  const action = url.searchParams.get("ac") || "list";
  if (!["list", "detail", "search"].includes(action)) return vodProxyError("Unsupported VOD action", 400);
  const page = url.searchParams.get("pg");
  if (page && (!/^\d{1,4}$/.test(page) || Number(page) < 1 || Number(page) > 1000)) {
    return vodProxyError("Invalid VOD page number", 400);
  }
  for (const key of ["t", "ids", "wd", "h", "year"]) {
    const value = url.searchParams.get(key);
    if (value !== null && (value.length > 128 || /[\u0000-\u001f]/.test(value))) {
      return vodProxyError("Invalid VOD query value", 400);
    }
  }
  const upstreamUrl = new URL(upstreamBase);
  for (const [key, value] of url.searchParams) upstreamUrl.searchParams.set(key, value);
  const cacheKey = new Request(url.href, { method: "GET" });
  let cached = null;
  try { cached = await caches.default.match(cacheKey); } catch {}
  if (cached) {
    const headers = new Headers(cached.headers);
    for (const [key, value] of Object.entries(CORS)) headers.set(key, value);
    headers.set("X-VELA-Source-Proxy", sourceId);
    return request.method === "HEAD" ? new Response(null, { status: cached.status, headers }) : new Response(cached.body, { status: cached.status, headers });
  }
  try {
    const fetchOptions = {
      method: "GET",
      headers: {
        "Accept": "application/json, text/plain;q=0.9, */*;q=0.1",
        "User-Agent": "VELA/0.2.0 (+https://vela.jiegex.workers.dev)",
        "Referer": new URL(upstreamBase).origin + "/",
      },
      signal: AbortSignal.timeout(15000),
    };
    let upstream = await fetch(upstreamUrl.href, { ...fetchOptions, redirect: "manual" });
    if ([301, 302, 303, 307, 308].includes(upstream.status)) {
      const location = upstream.headers.get("Location");
      if (!location) return vodProxyError("VOD source redirect is missing a target", 502, { reason: "redirect-without-location" });
      const redirectUrl = new URL(location, upstreamUrl);
      if (redirectUrl.protocol !== "https:" || redirectUrl.hostname !== upstreamUrl.hostname) {
        return vodProxyError("VOD source redirected outside its audited host", 502, { reason: "redirect-host-not-allowed" });
      }
      upstream = await fetch(redirectUrl.href, { ...fetchOptions, redirect: "error" });
    }
    if (!upstream.ok) return vodProxyError("VOD source temporarily unavailable", 502, { upstreamStatus: upstream.status });
    const body = await upstream.text();
    if (body.length > 2_500_000) return vodProxyError("VOD source response is too large", 502);
    let parsed;
    try { parsed = JSON.parse(body); } catch { return vodProxyError("VOD source returned invalid JSON", 502); }
    if (!parsed || typeof parsed !== "object") return vodProxyError("VOD source returned invalid data", 502);
    const headers = new Headers({
      ...CORS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=120, s-maxage=300",
      "X-Content-Type-Options": "nosniff",
      "X-VELA-Source-Proxy": sourceId,
    });
    const response = new Response(body, { status: 200, headers });
    try { await caches.default.put(cacheKey, response.clone()); } catch {}
    return request.method === "HEAD" ? new Response(null, { status: 200, headers }) : response;
  } catch (error) {
    const reason = error instanceof Error ? error.name : "UnknownError";
    console.error("[vela-vod-proxy] upstream fetch failed", sourceId, reason, error instanceof Error ? error.message : String(error));
    return vodProxyError("VOD source request failed; retry or use another candidate", 502, { reason });
  }
}

async function handleGoogleOAuth(request, env, pathname) {
  if (request.method !== "POST") return oauthError("Method Not Allowed", 405);
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return oauthError("Content-Type must be application/json", 415);
  }
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET) {
    return oauthError("Google TV OAuth credentials are not configured on this Worker", 503);
  }

  const limiter = pathname === "/oauth/google/device/code" ? env.OAUTH_DEVICE_LIMITER : env.OAUTH_TOKEN_LIMITER;
  if (limiter) {
    const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
    const { success } = await limiter.limit({ key: clientIp });
    if (!success) return oauthError("Google OAuth request rate limit exceeded", 429);
  }

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 8192) return oauthError("Request too large", 413);
    body = JSON.parse(raw);
  } catch {
    return oauthError("Invalid JSON request", 400);
  }

  const form = new URLSearchParams({ client_id: env.GOOGLE_OAUTH_CLIENT_ID });
  let endpoint;
  if (pathname === "/oauth/google/device/code") {
    const requested = Array.isArray(body.scopes) ? body.scopes : ["https://www.googleapis.com/auth/youtube.readonly"];
    const allowed = new Set(["https://www.googleapis.com/auth/youtube.readonly"]);
    if (!requested.length || requested.some((scope) => !allowed.has(scope))) {
      return oauthError("Requested OAuth scope is not allowed", 400);
    }
    form.set("scope", requested.join(" "));
    endpoint = "https://oauth2.googleapis.com/device/code";
  } else if (pathname === "/oauth/google/token") {
    const grantType = body.grant_type;
    if (grantType === "urn:ietf:params:oauth:grant-type:device_code" && typeof body.device_code === "string" && body.device_code.length > 0) {
      form.set("device_code", body.device_code.slice(0, 2048));
      form.set("grant_type", grantType);
    } else if (grantType === "refresh_token" && typeof body.refresh_token === "string" && body.refresh_token.length > 0) {
      form.set("refresh_token", body.refresh_token.slice(0, 4096));
      form.set("grant_type", grantType);
    } else {
      return oauthError("Unsupported OAuth grant request", 400);
    }
    form.set("client_secret", env.GOOGLE_OAUTH_CLIENT_SECRET);
    endpoint = "https://oauth2.googleapis.com/token";
  } else {
    return oauthError("Not Found", 404);
  }

  try {
    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      redirect: "error",
    });
    return oauthJson(upstream);
  } catch {
    return oauthError("Google OAuth service unavailable", 502);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();
    // Allow the same restricted VELA routes on Cloudflare's branch/unique preview hosts.
    // OAuth remains production-host-only below.
    const isVelaHost = host === "vela.jiegex.workers.dev" || host.endsWith("-vela.jiegex.workers.dev");

    if (isVelaHost && url.pathname === "/youtube/public/search") return handleYouTubePublicSearch(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (host === "vela.jiegex.workers.dev" && url.pathname.startsWith("/oauth/google/")) {
      return handleGoogleOAuth(request, env, url.pathname);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return textError("Method Not Allowed", 405);
    }

    if (isVelaHost && url.pathname.startsWith("/vod-source/")) {
      const sourceId = url.pathname.split("/")[2] || "";
      return handleVodSource(request, url, sourceId);
    }

    const isTvHost = host === "velatv.jiegex.workers.dev";

    const livePaths = new Set(["/live.m3u", "/JIEGEX-IPTV.m3u"]);
    const sportsPaths = new Set(["/sports.m3u", "/VELA-SPORTS.m3u"]);
    const upstream = livePaths.has(url.pathname) && (isTvHost || isVelaHost) ? LIVE
      : isTvHost && sportsPaths.has(url.pathname) ? SPORTS
      : null;

    if (upstream) {
        const fallbackBaseline = upstream === SPORTS ? SPORTS_PLAYLIST_BASELINE : LIVE_PLAYLIST_BASELINE;
        let cache = null;
        let cached = null;
        const cacheKey = new Request(new URL(url.pathname, url.origin).toString(), { method: "GET" });
        try {
          cache = caches.default;
          cached = await cache.match(cacheKey);
        } catch {
          // Edge cache is best-effort; an unavailable cache must not block upstream delivery.
        }
        try {
          const resolved = await new SourceHttp({ fetchImpl: fetch, cache, timeoutMs: 8000 }).fetchPlaylist(upstream);
          const contentHash = await sha256Hex(resolved.body);
          const headers = new Headers({
            ...CORS,
            "Content-Type": "audio/x-mpegurl; charset=utf-8",
            "Cache-Control": "public, max-age=300, s-maxage=300, stale-if-error=604800",
            "X-Content-Type-Options": "nosniff",
            "X-VELA-Worker-Version": workerVersion(env),
            "X-VELA-Distribution-Revision": distributionRevision(env),
            "X-VELA-Source": resolved.source,
            "X-VELA-Proxy": "cloudflare-worker",
            "X-VELA-Upstream-Revision": resolved.revision,
            "X-VELA-Content-SHA256": contentHash,
          });
          const cachedResponse = new Response(resolved.body, { status: 200, headers });
          try {
            await cache?.put(cacheKey, cachedResponse.clone());
          } catch {
            // A cache write failure must not turn a valid upstream response into an error.
          }
          return request.method === "HEAD"
            ? new Response(null, { status: 200, headers })
            : cachedResponse;
        } catch (error) {
          const diagnostics = Array.isArray(error?.diagnostics) ? error.diagnostics : [];
          const raw = diagnostics.find((item) => item.source === "github-raw");
          const jsdelivr = diagnostics.find((item) => item.source === "jsdelivr");
          const diagnosticHeaders = new Headers();
          if (raw) {
            diagnosticHeaders.set("X-Upstream-Raw-Status", raw.status);
            diagnosticHeaders.set("X-Upstream-Raw-Ms", String(raw.elapsedMs));
            diagnosticHeaders.set("X-Upstream-Raw-Error", raw.errorType);
            diagnosticHeaders.set("X-Upstream-Raw-Phase", raw.phase || "unknown");
            diagnosticHeaders.set("X-Upstream-Raw-Detail", String(raw.errorMessage || "").replace(/[^\x20-\x7E]/g, " ").slice(0, 160));
          }
          if (jsdelivr) {
            diagnosticHeaders.set("X-Upstream-Jsdelivr-Status", jsdelivr.status);
            diagnosticHeaders.set("X-Upstream-Jsdelivr-Ms", String(jsdelivr.elapsedMs));
            diagnosticHeaders.set("X-Upstream-Jsdelivr-Error", jsdelivr.errorType);
            diagnosticHeaders.set("X-Upstream-Jsdelivr-Phase", jsdelivr.phase || "unknown");
            diagnosticHeaders.set("X-Upstream-Jsdelivr-Detail", String(jsdelivr.errorMessage || "").replace(/[^\x20-\x7E]/g, " ").slice(0, 160));
          }
          console.error("[vela-playlist] pinned upstream fetch failed", JSON.stringify(diagnostics));
          // Retain sanitized diagnostics on either fallback response so preview curl can
          // identify HTTP status, timeout/TLS exception category, and elapsed time.
          let cachedMatchesRouteBaseline = false;
          if (cached) {
            try {
              const cachedHash = await sha256Hex(await cached.clone().text());
              const baselineHash = await sha256Hex(fallbackBaseline);
              cachedMatchesRouteBaseline = cachedHash === baselineHash;
            } catch {
              // An unreadable cache entry is not safe to serve as a stale playlist.
            }
          }
          if (cached && cachedMatchesRouteBaseline) {
            const headers = new Headers(cached.headers);
            for (const [key, value] of Object.entries(CORS)) headers.set(key, value);
            for (const [key, value] of diagnosticHeaders) headers.set(key, value);
            headers.set("X-VELA-Source", "edge-stale-fallback");
            headers.set("X-VELA-Proxy", "cloudflare-worker");
            headers.set("X-VELA-Worker-Version", workerVersion(env));
            headers.set("X-VELA-Distribution-Revision", distributionRevision(env));
            headers.set("X-VELA-Stale", "1");
            return request.method === "HEAD"
              ? new Response(null, { status: cached.status, headers })
              : new Response(cached.body, { status: cached.status, headers });
          }
          if (cached && !cachedMatchesRouteBaseline) {
            console.warn("[vela-playlist] rejected stale cache that does not match the route baseline", url.pathname);
          }

          // Last-resort immutable snapshot: a cold edge with both external mirrors down
          // must still serve the verified playlist rather than return a 502.
          const contentHash = await sha256Hex(fallbackBaseline);
          const headers = new Headers({
            ...CORS,
            "Content-Type": "audio/x-mpegurl; charset=utf-8",
            "Cache-Control": "public, max-age=60, s-maxage=300",
            "X-Content-Type-Options": "nosniff",
            "X-VELA-Worker-Version": workerVersion(env),
            "X-VELA-Distribution-Revision": distributionRevision(env),
            "X-VELA-Source": "embedded-baseline",
            "X-VELA-Proxy": "cloudflare-worker",
            "X-VELA-Upstream-Revision": "351a8a169970daf4072ac2adf699737a01d49669",
            "X-VELA-Content-SHA256": contentHash,
            "X-VELA-Stale": "1",
          });
          for (const [key, value] of diagnosticHeaders) headers.set(key, value);
          const fallback = new Response(fallbackBaseline, { status: 200, headers });
          try { await cache?.put(cacheKey, fallback.clone()); } catch {}
          return request.method === "HEAD"
            ? new Response(null, { status: 200, headers })
            : fallback;
        }
    }

    if (isVelaHost && ["/vod.json", "/sources/vod.json", "/ktv.json", "/sources/ktv.json"].includes(url.pathname)) {
      const isKtv = url.pathname.endsWith("/ktv.json");
      const assetPath = isKtv ? "/sources/ktv.json" : "/sources/vod.json";
      const assetUrl = new URL(assetPath, url);
      try {
        const response = await env.ASSETS.fetch(new Request(assetUrl, {
          method: request.method,
          headers: request.headers,
        }));
        if (!response.ok) return textError(isKtv ? "KTV catalog not found in deployed assets" : "VOD catalogue not found in deployed assets", response.status);
        const versioned = withHeaders(response, "application/json; charset=utf-8", env);
        const headers = new Headers(versioned.headers);
        const assetEtag = response.headers.get("ETag");
        if (assetEtag) headers.set("X-VELA-Asset-ETag", assetEtag);
        return new Response(versioned.body, { status: versioned.status, statusText: versioned.statusText, headers });
      } catch {
        return textError(isKtv ? "KTV catalog not found in deployed assets" : "VOD catalogue not found in deployed assets", 404);
      }
    }

    return withWorkerVersion(await env.ASSETS.fetch(request), env);
  },
};
