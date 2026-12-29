import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

const revision = "351a8a169970daf4072ac2adf699737a01d49669";
const liveUrl = `https://raw.githubusercontent.com/jiegex/jieiptv/${revision}/JIEGEX-IPTV.m3u`;
const sportsUrl = `https://raw.githubusercontent.com/jiegex/jieiptv/${revision}/VELA-SPORTS.m3u`;

test("velatv aliases proxy the matching public M3U with CORS", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const edgeCache = new Map();
  globalThis.caches = {
    default: {
      match: async (request) => edgeCache.get(request.url)?.clone(),
      put: async (request, response) => { edgeCache.set(request.url, response.clone()); },
    },
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  });

  for (const [path, expectedUrl] of [
    ["/live.m3u", liveUrl],
    ["/JIEGEX-IPTV.m3u", liveUrl],
    ["/sports.m3u", sportsUrl],
    ["/VELA-SPORTS.m3u", sportsUrl],
  ]) {
    globalThis.fetch = async (input, init) => {
      assert.equal(typeof input, "string");
      assert.equal(new Headers(init.headers).has("user-agent"), false);
      assert.equal(input, expectedUrl);
      return new Response("#EXTM3U\\n", { status: 200 });
    };
    const response = await worker.fetch(
      new Request("https://velatv.jiegex.workers.dev" + path),
      { ASSETS: { fetch: async () => new Response("asset") } },
    );
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), /audio\/x-mpegurl/i);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.match(await response.text(), /^#EXTM3U/);
  }
});

test("vela /live.m3u proxies the same immutable playlist as velatv", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const requested = [];
  globalThis.caches = { default: { match: async () => null, put: async () => {} } };
  globalThis.fetch = async (input, init) => {
    assert.equal(typeof input, "string");
    assert.equal(new Headers(init.headers).has("user-agent"), false);
    requested.push(input);
    return new Response("#EXTM3U\n#EXTINF:-1,VELA\nhttps://stream.test/live.m3u8\n", { status: 200 });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  });
  const response = await worker.fetch(
    new Request("https://vela.jiegex.workers.dev/live.m3u"),
    { CF_VERSION_METADATA: { id: "vela-test" }, VELA_DISTRIBUTION_REVISION: "vela-2026-12-28-p2", ASSETS: { fetch: async () => new Response("asset") } },
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /audio\/x-mpegurl/i);
  assert.equal(response.headers.get("X-VELA-Upstream-Revision"), revision);
  assert.deepEqual(requested, [liveUrl]);
  assert.match(await response.text(), /^#EXTM3U/);
});

test("vela VOD aliases serve the built static asset with JSON and CORS", async () => {
  const assets = {
    fetch: async (request) => {
      assert.equal(new URL(request.url).pathname, "/sources/vod.json");
      return new Response('{"schemaVersion":1}', { status: 200 });
    },
  };
  for (const path of ["/vod.json", "/sources/vod.json"]) {
    const response = await worker.fetch(
      new Request("https://vela.jiegex.workers.dev" + path),
      { ASSETS: assets },
    );
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), /application\/json/i);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.deepEqual(await response.json(), { schemaVersion: 1 });
  }
});

test("both Cloudflare public entry points report the same Worker version and verifiable source revision", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (input, init) => {
    assert.equal(typeof input, "string");
    assert.equal(new Headers(init.headers).has("user-agent"), false);
    assert.equal(input, liveUrl);
    return new Response("#EXTM3U\\n#EXTINF:-1,Versioned\\nhttps://stream.test/versioned.m3u8\\n", { status: 200 });
  };
  const env = {
    CF_VERSION_METADATA: { id: "deployment-version-test" },
    VELA_DISTRIBUTION_REVISION: "vela-2026-12-28-p2",
    ASSETS: {
      fetch: async () => new Response('{"schemaVersion":1}', {
        status: 200,
        headers: { "Content-Type": "application/json", ETag: '"catalog-etag-1"' },
      }),
    },
  };
  const catalog = await worker.fetch(new Request("https://vela.jiegex.workers.dev/vod.json"), env);
  const live = await worker.fetch(new Request("https://velatv.jiegex.workers.dev/live.m3u"), env);
  const velaLive = await worker.fetch(new Request("https://vela.jiegex.workers.dev/live.m3u"), env);
  assert.equal(catalog.headers.get("X-VELA-Worker-Version"), "deployment-version-test");
  assert.equal(live.headers.get("X-VELA-Worker-Version"), "deployment-version-test");
  assert.equal(catalog.headers.get("X-VELA-Distribution-Revision"), "vela-2026-12-28-p2");
  assert.equal(live.headers.get("X-VELA-Distribution-Revision"), catalog.headers.get("X-VELA-Distribution-Revision"));
  assert.equal(catalog.headers.get("X-VELA-Asset-ETag"), '"catalog-etag-1"');
  assert.equal(live.headers.get("X-VELA-Upstream-Revision"), revision);
  assert.match(live.headers.get("X-VELA-Content-SHA256"), /^[a-f0-9]{64}$/);
  assert.equal(live.headers.get("X-VELA-Proxy"), "cloudflare-worker");
  assert.equal(velaLive.headers.get("X-VELA-Upstream-Revision"), revision);
  assert.equal(velaLive.headers.get("X-VELA-Content-SHA256"), live.headers.get("X-VELA-Content-SHA256"));
});

test("preflight requests receive permissive CORS headers", async () => {
  const response = await worker.fetch(
    new Request("https://velatv.jiegex.workers.dev/live.m3u", { method: "OPTIONS" }),
    { ASSETS: { fetch: async () => new Response() } },
  );
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
});

test("unconfigured hostnames do not receive the built-in playlist proxy", async () => {
  let proxied = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { proxied = true; return new Response("#EXTM3U"); };
  try {
    const response = await worker.fetch(
      new Request("https://example.com/live.m3u"),
      { ASSETS: { fetch: async () => new Response("fallback", { status: 200 }) } },
    );
    assert.equal(response.status, 200);
    assert.equal(proxied, false);
    assert.equal(await response.text(), "fallback");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Google TV OAuth device-code request is proxied with a server-side client ID", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "https://oauth2.googleapis.com/device/code");
    const form = new URLSearchParams(init.body);
    assert.equal(form.get("client_id"), "vela-tv-client");
    assert.equal(form.get("scope"), "https://www.googleapis.com/auth/youtube.readonly");
    assert.equal(form.has("client_secret"), false);
    return Response.json({ device_code: "device-code", user_code: "ABCD-EFGH", expires_in: 1800, interval: 5 });
  };
  const response = await worker.fetch(new Request("https://vela.jiegex.workers.dev/oauth/google/device/code", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scopes: ["https://www.googleapis.com/auth/youtube.readonly"] }),
  }), { ASSETS: { fetch: async () => new Response() }, GOOGLE_OAUTH_CLIENT_ID: "vela-tv-client", GOOGLE_OAUTH_CLIENT_SECRET: "server-secret" });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.deepEqual(await response.json(), { device_code: "device-code", user_code: "ABCD-EFGH", expires_in: 1800, interval: 5 });
});

test("Google TV OAuth token exchange injects the secret only at the Worker", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "https://oauth2.googleapis.com/token");
    const form = new URLSearchParams(init.body);
    assert.equal(form.get("client_id"), "vela-tv-client");
    assert.equal(form.get("client_secret"), "server-secret");
    assert.equal(form.get("device_code"), "device-code");
    assert.equal(form.get("grant_type"), "urn:ietf:params:oauth:grant-type:device_code");
    return Response.json({ access_token: "access", refresh_token: "refresh", expires_in: 3600 });
  };
  const response = await worker.fetch(new Request("https://vela.jiegex.workers.dev/oauth/google/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: "device-code" }),
  }), { ASSETS: { fetch: async () => new Response() }, GOOGLE_OAUTH_CLIENT_ID: "vela-tv-client", GOOGLE_OAUTH_CLIENT_SECRET: "server-secret" });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.deepEqual(await response.json(), { access_token: "access", refresh_token: "refresh", expires_in: 3600 });
});

test("Google TV OAuth rejects unapproved scopes and missing Worker secrets", async () => {
  const base = "https://vela.jiegex.workers.dev/oauth/google/device/code";
  const request = (scopes) => new Request(base, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scopes }),
  });
  const env = { ASSETS: { fetch: async () => new Response() }, GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "secret" };
  const denied = await worker.fetch(request(["https://www.googleapis.com/auth/youtube"]), env);
  assert.equal(denied.status, 400);
  const missing = await worker.fetch(request(["https://www.googleapis.com/auth/youtube.readonly"]), { ASSETS: env.ASSETS });
  assert.equal(missing.status, 503);
});

test("Google OAuth proxy is not exposed on the live-playlist hostname", async () => {
  const response = await worker.fetch(new Request("https://velatv.jiegex.workers.dev/oauth/google/device/code", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scopes: ["https://www.googleapis.com/auth/youtube.readonly"] }),
  }), { ASSETS: { fetch: async () => new Response("fallback") } });
  assert.equal(response.status, 405);
});

test("Google OAuth device-code route applies the configured Cloudflare limiter", async () => {
  let calls = 0;
  const response = await worker.fetch(new Request("https://vela.jiegex.workers.dev/oauth/google/device/code", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.10" },
    body: JSON.stringify({ scopes: ["https://www.googleapis.com/auth/youtube.readonly"] }),
  }), {
    ASSETS: { fetch: async () => new Response() },
    GOOGLE_OAUTH_CLIENT_ID: "id",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    OAUTH_DEVICE_LIMITER: { limit: async ({ key }) => { calls++; assert.equal(key, "192.0.2.10"); return { success: false }; } },
  });
  assert.equal(calls, 1);
  assert.equal(response.status, 429);
  assert.match(response.headers.get("cache-control"), /no-store/);
});

test("vela KTV aliases serve the independent built static catalog with JSON and CORS", async () => {
  const assets = {
    fetch: async (request) => {
      assert.equal(new URL(request.url).pathname, "/sources/ktv.json");
      return new Response('{"schemaVersion":1,"catalog":"VELA-KTV","songs":[]}', { status: 200 });
    },
  };
  for (const path of ["/ktv.json", "/sources/ktv.json"]) {
    const response = await worker.fetch(
      new Request("https://vela.jiegex.workers.dev" + path),
      { ASSETS: assets },
    );
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), /application\/json/i);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.deepEqual(await response.json(), { schemaVersion: 1, catalog: "VELA-KTV", songs: [] });
  }
});

test("legacy mismatched stale cache entries are rejected and replaced by the pinned live baseline", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const cacheKey = "https://velatv.jiegex.workers.dev/live.m3u";
  const staleBody = "#EXTM3U\\n#EXTINF:-1,Legacy\\nhttps://stream.test/live.m3u8\\n";
  const edgeCache = new Map([[cacheKey, new Response(staleBody, {
    status: 200,
    headers: { "Content-Type": "audio/x-mpegurl" },
  })]]);
  globalThis.caches = {
    default: {
      match: async (request) => edgeCache.get(request.url)?.clone(),
      put: async (request, response) => { edgeCache.set(request.url, response.clone()); },
    },
  };
  globalThis.fetch = async () => new Response("upstream unavailable", { status: 503 });
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  });

  const response = await worker.fetch(new Request(cacheKey), { ASSETS: { fetch: async () => new Response() } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("X-VELA-Source"), "embedded-baseline");
  assert.equal(response.headers.get("X-VELA-Stale"), "1");
  const body = await response.text();
  assert.match(body, /^#EXTM3U/);
  assert.notEqual(body, staleBody);
});

test("edge cache read failure does not block a healthy primary playlist", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      match: async () => { throw new Error("cache read unavailable"); },
      put: async () => {},
    },
  };
  globalThis.fetch = async (input, init) => {
    assert.equal(typeof input, "string");
    assert.equal(new Headers(init.headers).has("user-agent"), false);
    assert.equal(input, liveUrl);
    return new Response("#EXTM3U\\n#EXTINF:-1,Primary\\nhttps://stream.test/primary.m3u8\\n", { status: 200 });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  });

  const response = await worker.fetch(new Request("https://velatv.jiegex.workers.dev/live.m3u"), { ASSETS: { fetch: async () => new Response() } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("X-VELA-Source"), "github-raw");
});

test("edge cache write failure does not discard a healthy upstream response", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      match: async () => null,
      put: async () => { throw new Error("cache write unavailable"); },
    },
  };
  globalThis.fetch = async (input, init) => {
    assert.equal(typeof input, "string");
    assert.equal(new Headers(init.headers).has("user-agent"), false);
    assert.equal(input, liveUrl);
    return new Response("#EXTM3U\\n#EXTINF:-1,Primary\\nhttps://stream.test/primary.m3u8\\n", { status: 200 });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  });

  const response = await worker.fetch(new Request("https://velatv.jiegex.workers.dev/live.m3u"), { ASSETS: { fetch: async () => new Response() } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.match(await response.text(), /^#EXTM3U/);
});

test("primary playlist failure falls through to the jsDelivr mirror", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const edgeCache = new Map();
  globalThis.caches = {
    default: {
      match: async (request) => edgeCache.get(request.url)?.clone(),
      put: async (request, response) => { edgeCache.set(request.url, response.clone()); },
    },
  };
  const mirrorUrl = `https://cdn.jsdelivr.net/gh/jiegex/jieiptv@${revision}/JIEGEX-IPTV.m3u`;
  globalThis.fetch = async (input, init) => {
    assert.equal(typeof input, "string");
    assert.equal(new Headers(init.headers).has("user-agent"), false);
    if (input === liveUrl) return new Response("primary unavailable", { status: 503 });
    assert.equal(input, mirrorUrl);
    return new Response("#EXTM3U\\n#EXTINF:-1,Mirror\\nhttps://stream.test/mirror.m3u8\\n", { status: 200 });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  });

  const response = await worker.fetch(new Request("https://velatv.jiegex.workers.dev/live.m3u"), { ASSETS: { fetch: async () => new Response() } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("X-VELA-Source"), "jsdelivr");
  assert.match(await response.text(), /^#EXTM3U/);
});

test("VELA VOD proxy keeps only six allowlisted playable candidate IDs, and adds CORS", async (t) => {
  const originalFetch=globalThis.fetch,originalCaches=globalThis.caches;
  const cache=new Map();globalThis.caches={default:{match:async request=>cache.get(request.url)?.clone(),put:async(request,response)=>{cache.set(request.url,response.clone())}}};
  t.after(()=>{globalThis.fetch=originalFetch;if(originalCaches===undefined)delete globalThis.caches;else globalThis.caches=originalCaches});
  const sources={
    "360":"https://360zy.com/api.php/seaxml/vod/",
    "modu":"https://caiji.moduapi.cc/api.php/provide/vod/",
    "ruyi":"https://cj.rycjapi.com/api.php/provide/vod/",
    "360cms":"https://360zy.com/api.php/provide/vod/",
    "ck":"https://ckzy.me/api.php/provide/vod/",
    "mdzy":"https://www.mdzyapi.com/api.php/provide/vod/"
  };
  for(const [id,upstream] of Object.entries(sources)){
    globalThis.fetch=async url=>{assert.ok(String(url).startsWith(upstream),id);return Response.json({code:1,list:[]})};
    const response=await worker.fetch(new Request("https://vela.jiegex.workers.dev/vod-source/"+id+"?ac=list&pg=1"),{ASSETS:{fetch:async()=>new Response()}});
    assert.equal(response.status,200,id);
    assert.equal(response.headers.get("access-control-allow-origin"),"*",id);
    assert.equal(response.headers.get("X-VELA-Source-Proxy"),id,id);
    assert.deepEqual(await response.json(),{code:1,list:[]},id);
  }
  for(const id of ["not-audited","hongniu","quantum"]){
    const denied=await worker.fetch(new Request("https://vela.jiegex.workers.dev/vod-source/"+id+"?ac=list"),{ASSETS:{fetch:async()=>new Response()}});
    assert.equal(denied.status,404,id);
  }
});
test("VELA branch preview hosts expose the allowlisted VOD proxy without exposing OAuth", async (t) => {
  const originalFetch=globalThis.fetch,originalCaches=globalThis.caches;
  const cache=new Map();
  globalThis.caches={default:{match:async request=>cache.get(request.url)?.clone(),put:async(request,response)=>cache.set(request.url,response.clone())}};
  t.after(()=>{globalThis.fetch=originalFetch;if(originalCaches===undefined)delete globalThis.caches;else globalThis.caches=originalCaches});
  globalThis.fetch=async(url,init)=>{
    assert.equal(url,"https://360zy.com/api.php/seaxml/vod/?ac=list&pg=1");
    assert.equal(init.redirect,"manual");
    return Response.json({class:[{type_id:"1",type_name:"电影"}],list:[]});
  };
  const previewHost="https://fix-vela-910-web-ux-quality-gates-vela.jiegex.workers.dev";
  const response=await worker.fetch(new Request(previewHost+"/vod-source/360?ac=list&pg=1"),{ASSETS:{fetch:async()=>new Response("fallback")}});
  assert.equal(response.status,200);
  assert.equal(response.headers.get("access-control-allow-origin"),"*");
  assert.equal(response.headers.get("x-vela-source-proxy"),"360");
  assert.deepEqual(await response.json(),{class:[{type_id:"1",type_name:"电影"}],list:[]});
  const oauth=await worker.fetch(new Request(previewHost+"/oauth/google/device/code",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({scopes:["https://www.googleapis.com/auth/youtube.readonly"]})}),{ASSETS:{fetch:async()=>new Response("fallback")}});
  assert.equal(oauth.status,405,"Preview hosts must not expose production OAuth routes");
});

test("VELA VOD proxy follows same-host redirects and rejects cross-host redirects", async (t) => {
  const originalFetch=globalThis.fetch,originalCaches=globalThis.caches;
  const cache=new Map();
  globalThis.caches={default:{match:async request=>cache.get(request.url)?.clone(),put:async(request,response)=>cache.set(request.url,response.clone())}};
  t.after(()=>{globalThis.fetch=originalFetch;if(originalCaches===undefined)delete globalThis.caches;else globalThis.caches=originalCaches});
  let calls=[];
  globalThis.fetch=async(url,init)=>{
    calls.push({url,redirect:init.redirect});
    if(calls.length===1)return new Response(null,{status:302,headers:{Location:"/api.php/seaxml/vod/?ac=list&pg=1"}});
    return Response.json({class:[],list:[]});
  };
  const env={ASSETS:{fetch:async()=>new Response("fallback")}};
  const same=await worker.fetch(new Request("https://vela.jiegex.workers.dev/vod-source/360?ac=list&pg=1"),env);
  assert.equal(same.status,200);
  assert.equal(calls.length,2);
  assert.equal(calls[0].redirect,"manual");
  assert.equal(calls[1].redirect,"error");
  calls=[];
  globalThis.fetch=async(url,init)=>{
    calls.push({url,redirect:init.redirect});
    return new Response(null,{status:302,headers:{Location:"https://untrusted.example/redirect"}});
  };
  const cross=await worker.fetch(new Request("https://vela.jiegex.workers.dev/vod-source/360?ac=list&pg=2"),env);
  assert.equal(cross.status,502);
  assert.deepEqual(await cross.json(),{error:"VOD source redirected outside its audited host",reason:"redirect-host-not-allowed"});
  assert.equal(calls.length,1,"Cross-host redirect targets must never be fetched");
});

test("VELA VOD candidate proxy rejects arbitrary URLs, unsupported actions and unknown source IDs", async () => {
  const originalFetch=globalThis.fetch;let called=false;globalThis.fetch=async()=>{called=true;return Response.json({})};
  try{
    for(const path of ["/vod-source/unknown?ac=list","/vod-source/360?url=https://attacker.invalid","/vod-source/360?ac=exec"]){
      const response=await worker.fetch(new Request("https://vela.jiegex.workers.dev"+path),{ASSETS:{fetch:async()=>new Response()}});
      assert.ok([400,404].includes(response.status),path);
    }
    assert.equal(called,false,"Rejected proxy requests must never reach fetch");
  }finally{globalThis.fetch=originalFetch}
});

test("public YouTube category catalogue applies official filters, pagination and eight-hour cache",async t=>{
 const originalFetch=globalThis.fetch,originalCaches=globalThis.caches,cache=new Map(),calls=[];
 globalThis.caches={default:{match:async r=>cache.get(r.url)?.clone(),put:async(r,v)=>cache.set(r.url,v.clone())}};
 globalThis.fetch=async input=>{const url=new URL(String(input));calls.push(url);assert.equal(url.searchParams.get("key"),"worker-secret");if(url.pathname.endsWith("/search"))return Response.json({items:[{id:{videoId:"abc123"}}],nextPageToken:"page-two"});return Response.json({items:[{id:"abc123",snippet:{title:"Restored documentary",channelTitle:"Official Archive",thumbnails:{high:{url:"https://img.youtube.com/vi/abc123/hqdefault.jpg"}}},contentDetails:{duration:"PT1H2M3S"},status:{privacyStatus:"public",embeddable:true}}]})};
 t.after(()=>{globalThis.fetch=originalFetch;if(originalCaches===undefined)delete globalThis.caches;else globalThis.caches=originalCaches});
 const env={ASSETS:{fetch:async()=>new Response()},YOUTUBE_DATA_API_KEY:"worker-secret"},request=new Request("https://vela.jiegex.workers.dev/youtube/public/search?category=documentary");
 const response=await worker.fetch(request,env);assert.equal(response.status,200);assert.match(response.headers.get("cache-control"),/s-maxage=28800/);
 const payload=await response.json();assert.equal(payload.items[0].duration,"1:02:03");assert.equal(payload.nextPageToken,"page-two");
 const search=calls.find(url=>url.pathname.endsWith("/search"));assert.equal(search.searchParams.get("videoCategoryId"),"27");assert.equal(search.searchParams.get("videoDuration"),"long");assert.equal(search.searchParams.get("videoEmbeddable"),"true");assert.equal(search.searchParams.get("pageToken"),null);assert.equal(calls.length,2);
 await worker.fetch(request,env);assert.equal(calls.length,2,"Cache must avoid repeated search.list calls");
 await worker.fetch(new Request(request.url+"&pageToken=page-two"),env);assert.equal(calls.length,4,"Pagination fetches only when requested");assert.equal(calls[2].searchParams.get("pageToken"),"page-two");assert.equal(JSON.stringify(payload).includes("worker-secret"),false);
});
test("YouTube classic and music categories use official category IDs and long-form filters",async t=>{
 const originalFetch=globalThis.fetch,calls=[];globalThis.fetch=async input=>{const u=new URL(String(input));calls.push(u);return u.pathname.endsWith("/search")?Response.json({items:[{id:{videoId:"video-"+calls.length}}]}):Response.json({items:[]})};
 t.after(()=>{globalThis.fetch=originalFetch});const env={ASSETS:{fetch:async()=>new Response()},YOUTUBE_DATA_API_KEY:"secret"};
 await worker.fetch(new Request("https://vela.jiegex.workers.dev/youtube/public/search?category=classic"),env);await worker.fetch(new Request("https://vela.jiegex.workers.dev/youtube/public/search?category=music"),env);
 assert.equal(calls[0].searchParams.get("videoCategoryId"),"1");assert.equal(calls[0].searchParams.get("videoDuration"),"long");assert.equal(calls[0].searchParams.get("videoLicense"),"creativeCommon");assert.equal(calls[2].searchParams.get("videoCategoryId"),"10");assert.equal(calls[2].searchParams.get("videoDuration"),"long");
});
test("YouTube public catalogue rejects unknown categories and missing Worker secret",async()=>{
 const base="https://vela.jiegex.workers.dev/youtube/public/search",unknown=await worker.fetch(new Request(base+"?category=opera"),{ASSETS:{fetch:async()=>new Response()},YOUTUBE_DATA_API_KEY:"secret"});assert.equal(unknown.status,400);
 const missing=await worker.fetch(new Request(base+"?category=popular"),{ASSETS:{fetch:async()=>new Response()}});assert.equal(missing.status,503);assert.deepEqual(await missing.json(),{error:{code:"notConfigured",message:"YouTube 公共目录尚未配置服务密钥。"}});
});

test("public YouTube catalogue fails closed when the Worker secret is missing", async () => {
  const response=await worker.fetch(new Request("https://vela.jiegex.workers.dev/youtube/public/search?q=film"),{ASSETS:{fetch:async()=>new Response()}});
  assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{error:{code:"notConfigured",message:"YouTube 公共目录尚未配置服务密钥。"}});
});
