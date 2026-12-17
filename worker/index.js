const LIVE = "https://raw.githubusercontent.com/jiegex/jieiptv/main/JIEGEX-IPTV.m3u";
const SPORTS = "https://raw.githubusercontent.com/jiegex/jieiptv/main/VELA-SPORTS.m3u";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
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
