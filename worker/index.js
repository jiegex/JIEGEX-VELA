const LIVE = "https://raw.githubusercontent.com/jiegex/jieiptv/main/JIEGEX-IPTV.m3u";
const SPORTS = "https://raw.githubusercontent.com/jiegex/jieiptv/main/VELA-SPORTS.m3u";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

function withHeaders(response, contentType) {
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
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store, private");
  headers.set("Pragma", "no-cache");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

const LIVE = "https://raw.githubusercontent.com/jiegex/jieiptv/main/JIEGEX-IPTV.m3u";
const SPORTS = "https://raw.githubusercontent.com/jiegex/jieiptv/main/VELA-SPORTS.m3u";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

function withHeaders(response, contentType) {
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
  const response = textError(message, status, "application/json; charset=utf-8");
  response.headers.set("Cache-Control", "no-store, private");
  response.headers.set("Pragma", "no-cache");
  return response;
}

function oauthJson(response) {
  const headers = new Headers(CORS);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store, private");
  headers.set("Pragma", "no-cache");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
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

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (host === "vela.jiegex.workers.dev" && url.pathname.startsWith("/oauth/google/")) {
      return handleGoogleOAuth(request, env, url.pathname);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return textError("Method Not Allowed", 405);
    }

    const isTvHost = host === "velatv.jiegex.workers.dev";
    const isVelaHost = host === "vela.jiegex.workers.dev";

    if (isTvHost) {
      const livePaths = new Set(["/live.m3u", "/JIEGEX-IPTV.m3u"]);
      const sportsPaths = new Set(["/sports.m3u", "/VELA-SPORTS.m3u"]);
      const upstream = livePaths.has(url.pathname) ? LIVE
        : sportsPaths.has(url.pathname) ? SPORTS
        : null;

      if (upstream) {
        try {
          const response = await fetch(upstream, {
            method: request.method,
            headers: {
              "User-Agent": "JIEGEX-VELA-Worker/1.0",
              "Accept": "audio/x-mpegurl, application/vnd.apple.mpegurl, text/plain, */*",
            },
            cf: { cacheTtl: 300, cacheEverything: true },
          });
          if (!response.ok) {
            return withHeaders(new Response("Upstream playlist unavailable", { status: response.status }), "text/plain; charset=utf-8");
          }
          return withHeaders(response, "audio/x-mpegurl; charset=utf-8");
        } catch {
          return textError("Upstream playlist unavailable", 502);
        }
      }
    }

    if (isVelaHost && (url.pathname === "/vod.json" || url.pathname === "/sources/vod.json")) {
      const assetUrl = new URL("/sources/vod.json", url);
      try {
        const response = await env.ASSETS.fetch(new Request(assetUrl, {
          method: request.method,
          headers: request.headers,
        }));
        return withHeaders(response, "application/json; charset=utf-8");
      } catch {
        return textError("VOD catalogue not found in deployed assets", 404, "application/json; charset=utf-8");
      }
    }

    return env.ASSETS.fetch(request);
  },
};
