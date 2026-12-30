import { normalizeCacheRelativePath } from "./cache-manifest.js";

const PROVIDERS = [
  ["baidu", /(^|\.)pan\.baidu\.com$/i],
  ["quark", /(^|\.)pan\.quark\.cn$/i],
  ["115", /(^|\.)115\.com$/i],
  ["aliyun", /(^|\.)(alipan\.com|aliyundrive\.com)$/i],
  ["mobile", /(^|\.)(caiyun\.139\.com|yun\.139\.com|139\.com)$/i],
  ["google-drive", /(^|\.)(drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com)$/i],
  ["onedrive", /(^|\.)(1drv\.ms|onedrive\.live\.com|sharepoint\.com)$/i]
];
const MEDIA_EXT = /\.(m3u8|mpd|mp4|m4v|mkv|ts|mov|webm)(?:$|[?#])/i;
const GB = 1024 ** 3;
function isCustomerLanHost(hostname) {
  const host = String(hostname || "").replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".local")) return true;
  if (host === "::1" || (host.includes(":") && (/^[fcfd]/.test(host) || /^fe[89ab][0-9a-f]:/.test(host)))) return true;
  if (host.startsWith("::ffff:")) return isCustomerLanHost(host.slice(7));
  const parts = host.split(".");
  if (parts.length !== 4) return false;
  const octets = parts.map(part => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255 ? Number(part) : -1);
  if (octets.some(value => value < 0)) return false;
  const [a,b] = octets;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || a === 127;
}

export function detectCloudProvider(value) {
  try { const url = new URL(value); return PROVIDERS.find(([, pattern]) => pattern.test(url.hostname))?.[0] || null; }
  catch { return null; }
}
export function cacheRootForMount(mountPath) {
  const raw = String(mountPath || "").trim();
  const mount = raw.length > 1 ? raw.replace(/\/+$/, "") : raw;
  if (mount === "/") throw new Error("A storage mount path is required; root-wide cache operations are forbidden");
  if (!mount.startsWith("/") || mount.startsWith("//") || mount.includes("\\") || /%2f|%5c|%2e/i.test(mount) || mount.split("/").some(part => part === "." || part === "..")) throw new Error("OpenList mount path must be an absolute, normalized path");
  return mount + "/VELA_Cache";
}
export function isInsideCache(cacheRoot, candidate) {
  try {
    const root = String(cacheRoot || "").replace(/\/+$/, "");
    const path = String(candidate || "");
    if (!root.startsWith("/") || root.includes("\\") || /%2f|%5c|%2e/i.test(root) || root.split("/").some(part => part === ".." || part === ".")) return false;
    if (!path.startsWith(root + "/") || path.includes("\\") || /%2f|%5c|%2e/i.test(path)) return false;
    return normalizeCacheRelativePath(path.slice(root.length + 1)).length > 0;
  } catch { return false; }
}

export class OpenListClient {
  constructor({ baseUrl, token, fetchImpl = fetch, cacheManifest = null }) {
    const base = new URL(baseUrl);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error("OpenList base URL must be a clean HTTP(S) URL without embedded credentials");
    if (!isCustomerLanHost(base.hostname)) throw new Error("OpenList 仅允许连接客户自己的局域网地址（RFC1918 / IPv6 ULA / .local）");
    if (!String(token || "").trim()) throw new Error("OpenList API token is required");
    this.baseUrl = base.toString().replace(/\/+$/, "");
    this.token = String(token).trim();
    this.fetchImpl = fetchImpl;
    this.cacheManifest = cacheManifest;
  }
  async request(endpoint, body) {
    const response = await this.fetchImpl(this.baseUrl + "/api/fs/" + endpoint, {
      method: "POST", headers: { Authorization: this.token, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body), redirect: "error"
    });
    if (!response.ok) throw new Error("OpenList HTTP " + response.status);
    const payload = await response.json();
    if (payload?.code !== 200) throw new Error("OpenList: " + (payload?.message || "API request failed"));
    return payload.data;
  }
  list(path, page = 1, perPage = 0) { return this.request("list", { path, password: "", page, per_page: perPage, refresh: true }); }
  get(path) { return this.request("get", { path, password: "" }); }
  mkdir(path) { return this.request("mkdir", { path }); }
  async ensureCacheDirectory(mountPath) {
    const root = cacheRootForMount(mountPath);
    try { await this.list(root); }
    catch (error) {
      if (!/404|not found|不存在|no such/i.test(String(error?.message || error))) throw error;
      await this.mkdir(root);
      await this.list(root);
    }
    return root;
  }
  async enqueueDirectTransfer(mountPath, mediaUrl) {
    const cachePath = cacheRootForMount(mountPath);
    const provider = detectCloudProvider(mediaUrl);
    if (provider) return { status: "manual-required", provider, cachePath, reason: "Provider share links require that provider's own authorization/driver; a share page is not a direct media URL." };
    const url = new URL(mediaUrl);
    if (!["http:", "https:"].includes(url.protocol) || !MEDIA_EXT.test(url.href)) throw new Error("Only a direct HTTP(S) media URL can use OpenList SimpleHttp offline download");
    await this.ensureCacheDirectory(mountPath);
    const data = await this.request("add_offline_download", { path: cachePath, urls: [url.toString()], tool: "SimpleHttp", delete_policy: "delete_never" });
    return { status: "queued", cachePath, data };
  }
  async listCacheFiles(mountPath, maxDepth = 8) {
    const root = cacheRootForMount(mountPath), files = [];
    const visit = async (dir, depth) => {
      if (depth > maxDepth) throw new Error("Cache scan depth limit exceeded");
      const data = await this.list(dir);
      for (const item of data?.content || []) {
        const path = dir.replace(/\/+$/, "") + "/" + item.name;
        if (!isInsideCache(root, path)) throw new Error("OpenList returned a path outside the VELA_Cache whitelist");
        if (item.is_dir) await visit(path, depth + 1); else files.push({ ...item, path, parent: dir });
      }
    };
    await visit(root, 0);
    return files;
  }
  async removeCacheFile() {
    throw new Error("Direct cache deletion is disabled; use manifest preview and explicit two-phase confirmation");
  }
  async previewCacheCleanup(options = {}) {
    if (!this.cacheManifest) return { status: "cleanup-blocked", reason: "manifest-store-not-configured", items: [] };
    return this.cacheManifest.preview(options);
  }
  async confirmCacheCleanup(options = {}) {
    if (!this.cacheManifest) return { status: "cleanup-blocked", reason: "manifest-store-not-configured", deleted: [] };
    return this.cacheManifest.confirmDelete(options);
  }
  async cleanupCache() {
    return { status: "cleanup-blocked", reason: "automatic-cleanup-disabled-by-default", deleted: [] };
  }
}
