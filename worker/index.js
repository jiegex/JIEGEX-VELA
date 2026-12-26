const LIVE = "https://raw.githubusercontent.com/jiegex/jieiptv/main/JIEGEX-IPTV.m3u";
const SPORTS = "https://raw.githubusercontent.com/jiegex/jieiptv/main/VELA-SPORTS.m3u";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Range",
  "Access-Control-Max-Age": "86400",
};

function withHeaders(response, contentType = response.headers.get("Content-Type") || "application/json; charset=utf-8") {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS)) headers.set(key, value);
  headers.set("Content-Type", contentType);
  headers.set("X-Content-Type-Options", "nosniff");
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


const VOD_UPSTREAMS = Object.freeze({
  "360": "https://360zy.com/api.php/seaxml/vod/",
  "modu": "https://caiji.moduapi.cc/api.php/provide/vod/",
  "ruyi": "https://cj.rycjapi.com/api.php/provide/vod/",
  "360cms": "https://360zy.com/api.php/provide/vod/",
  "ck": "https://ckzy.me/api.php/provide/vod/",
  "mdzy": "https://www.mdzyapi.com/api.php/provide/vod/",
  "quantum": "https://cj.lziapi.com/api.php/provide/vod/",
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

async function handleVodImage(request, url, sourceId) {
  const upstreamBase = VOD_UPSTREAMS[sourceId];
  if (!upstreamBase || !["GET", "HEAD"].includes(request.method)) return vodProxyError("VOD image not found", 404);
  const rawTarget = url.searchParams.get("url");
  if (!rawTarget || [...url.searchParams.keys()].some(key => key !== "url")) return vodProxyError("VOD image URL is required", 400);
  let target;
  let upstreamOrigin;
  try {
    target = new URL(rawTarget);
    upstreamOrigin = new URL(upstreamBase);
  } catch { return vodProxyError("Invalid VOD image URL", 400); }
  const host = target.hostname.toLowerCase();
  const sourceHost = upstreamOrigin.hostname.toLowerCase();
  const sameProvider = host === sourceHost || host.endsWith("." + sourceHost);
  if (!sameProvider || !["http:", "https:"].includes(target.protocol) || target.username || target.password ||
      (target.port && !["80", "443"].includes(target.port)) || !host || host === "localhost" ||
      host.endsWith(".localhost") || /^[0-9.]+$/.test(host) || host.includes(":")) {
    return vodProxyError("VOD image host is outside the audited provider", 403);
  }
  const cacheKey = new Request(url.href, { method: "GET" });
  let cached = null;
  try { cached = await caches.default.match(cacheKey); } catch {}
  if (cached) {
    const headers = new Headers(cached.headers);
    for (const [key, value] of Object.entries(CORS)) headers.set(key, value);
    return request.method === "HEAD" ? new Response(null, { status: cached.status, headers }) : new Response(cached.body, { status: cached.status, headers });
  }
  try {
    const fetchOptions = {
      method: "GET",
      headers: {
        "Accept": "image/avif,image/webp,image/apng,image/*;q=0.8,*/*;q=0.1",
        "User-Agent": "VELA/0.2.0 (+https://vela.jiegex.workers.dev)",
        "Referer": upstreamOrigin.origin + "/",
      },
      signal: AbortSignal.timeout(12000),
      redirect: "manual",
    };
    let response = await fetch(target.href, fetchOptions);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("Location");
      if (!location) return vodProxyError("VOD image redirect has no target", 502);
      const redirected = new URL(location, target);
      const redirectedHost = redirected.hostname.toLowerCase();
      if (!["http:", "https:"].includes(redirected.protocol) ||
          !(redirectedHost === sourceHost || redirectedHost.endsWith("." + sourceHost))) {
        return vodProxyError("VOD image redirected outside its audited provider", 502);
      }
      response = await fetch(redirected.href, { ...fetchOptions, redirect: "error" });
    }
    if (!response.ok) return vodProxyError("VOD image temporarily unavailable", 502, { upstreamStatus: response.status });
    const contentType = (response.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (!/^image\/(?:jpeg|png|webp|gif|avif|bmp)$/.test(contentType)) return vodProxyError("VOD image returned an unsupported content type", 415);
    const body = await response.arrayBuffer();
    if (!body.byteLength || body.byteLength > 8_000_000) return vodProxyError("VOD image size is outside the allowed range", 413);
    const headers = new Headers({
      ...CORS,
      "Content-Type": contentType,
      "Content-Length": String(body.byteLength),
      "Cache-Control": "public, max-age=86400, s-maxage=604800",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    const result = new Response(body, { status: 200, headers });
    try { await caches.default.put(cacheKey, result.clone()); } catch {}
    return request.method === "HEAD" ? new Response(null, { status: 200, headers }) : result;
  } catch (error) {
    const reason = error instanceof Error ? error.name : "UnknownError";
    console.error("[vela-vod-image] upstream fetch failed", sourceId, reason, error instanceof Error ? error.message : String(error));
    return vodProxyError("VOD image request failed", 502, { reason });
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

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (host === "vela.jiegex.workers.dev" && url.pathname.startsWith("/oauth/google/")) {
      return handleGoogleOAuth(request, env, url.pathname);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return textError("Method Not Allowed", 405);
    }

    if (isVelaHost && url.pathname.startsWith("/vod-image/")) {
      const sourceId = url.pathname.split("/")[2] || "";
      return handleVodImage(request, url, sourceId);
    }
    if (isVelaHost && url.pathname.startsWith("/vod-source/")) {
      const sourceId = url.pathname.split("/")[2] || "";
      return handleVodSource(request, url, sourceId);
    }

    const isTvHost = host === "velatv.jiegex.workers.dev";

    if (isTvHost) {
      const livePaths = new Set(["/live.m3u", "/JIEGEX-IPTV.m3u"]);
      const sportsPaths = new Set(["/sports.m3u", "/VELA-SPORTS.m3u"]);
      const upstream = livePaths.has(url.pathname) ? LIVE
        : sportsPaths.has(url.pathname) ? SPORTS
        : null;

      if (upstream) {
        let cache = null;
        let cached = null;
        const cacheKey = new Request(new URL(url.pathname, url.origin).toString(), { method: "GET" });
        try {
          cache = caches.default;
          cached = await cache.match(cacheKey);
        } catch {
          // Edge cache is best-effort; an unavailable cache must not block upstream delivery.
        }
        const candidates = [
          upstream,
          upstream.replace("https://raw.githubusercontent.com/jiegex/jieiptv/main/", "https://cdn.jsdelivr.net/gh/jiegex/jieiptv@main/"),
        ];
        for (const candidate of [...new Set(candidates)]) {
          try {
            const response = await fetch(candidate, {
              method: "GET",
              headers: {
                "User-Agent": "JIEGEX-VELA-Worker/1.0",
                "Accept": "audio/x-mpegurl, application/vnd.apple.mpegurl, text/plain, */*",
              },
              signal: AbortSignal.timeout(8000),
            });
            if (!response.ok) continue;
            const body = await response.text();
            if (!body.trim().startsWith("#EXTM3U")) continue;
            const headers = new Headers({
              ...CORS,
              "Content-Type": "audio/x-mpegurl; charset=utf-8",
              "Cache-Control": "public, max-age=300, s-maxage=86400, stale-if-error=604800",
              "X-Content-Type-Options": "nosniff",
              "X-VELA-Source": candidate.includes("cdn.jsdelivr.net") ? "github-mirror" : "github-primary",
            });
            const cachedResponse = new Response(body, { status: 200, headers });
            try {
              await cache?.put(cacheKey, cachedResponse.clone());
            } catch {
              // A cache write failure must not turn a valid upstream response into an error.
            }
            return request.method === "HEAD"
              ? new Response(null, { status: 200, headers })
              : cachedResponse;
          } catch {
            // Try the next mirror, then fall back to the last known-good edge copy.
          }
        }
        if (cached) {
          const headers = new Headers(cached.headers);
          for (const [key, value] of Object.entries(CORS)) headers.set(key, value);
          headers.set("X-VELA-Source", "edge-stale-fallback");
          headers.set("X-VELA-Stale", "1");
          return request.method === "HEAD"
            ? new Response(null, { status: cached.status, headers })
            : new Response(cached.body, { status: cached.status, headers });
        }
        return textError("Playlist upstreams unavailable and no cached valid version exists", 502);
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
        return withHeaders(response, "application/json; charset=utf-8");
      } catch {
        return textError(isKtv ? "KTV catalog not found in deployed assets" : "VOD catalogue not found in deployed assets", 404);
      }
    }

    return env.ASSETS.fetch(request);
  },
};
