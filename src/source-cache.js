const memory = new Map();
let databasePromise;

export const DEFAULT_SOURCE_CACHE_MAX_STALE_MS = 24 * 60 * 60 * 1000;

function openDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!databasePromise) {
    databasePromise = new Promise(resolve => {
      const request = indexedDB.open('vela-source-cache', 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('responses')) db.createObjectStore('responses', { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
  }
  return databasePromise;
}

function normalizeEntry(value) {
  if (typeof value === 'string') return { text: value, savedAt: 0 };
  if (!value || typeof value.text !== 'string') return null;
  return { text: value.text, savedAt: Number.isFinite(value.savedAt) ? value.savedAt : 0, metadata: value.metadata && typeof value.metadata === "object" ? value.metadata : {} };
}

async function readEntry(key) {
  if (memory.has(key)) return normalizeEntry(memory.get(key));
  const db = await openDatabase();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const request = db.transaction('responses', 'readonly').objectStore('responses').get(key);
      request.onsuccess = () => {
        const entry = normalizeEntry(request.result);
        if (entry) memory.set(key, entry);
        resolve(entry);
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function readSourceCacheEntry(key, options = {}) {
  const entry = await readEntry(key);
  if (!entry) return null;
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const ageMs = entry.savedAt > 0 ? Math.max(0, now - entry.savedAt) : Number.POSITIVE_INFINITY;
  const maxAgeMs = Number.isFinite(options.maxAgeMs) ? Math.max(0, options.maxAgeMs) : Number.POSITIVE_INFINITY;
  if (ageMs > maxAgeMs) return null;
  return { ...entry, ageMs, stale: ageMs > 0 };
}

export async function readSourceCache(key, options = {}) {
  return (await readSourceCacheEntry(key, options))?.text ?? null;
}

export async function writeSourceCache(key, text, options = {}) {
  if (typeof text !== 'string' || !text.trim()) return;
  const entry = { key, text, savedAt: Number.isFinite(options.savedAt) ? options.savedAt
    : Number.isFinite(options.now) ? options.now : Date.now(), metadata: options.metadata && typeof options.metadata === "object" ? options.metadata : {} };
  memory.set(key, entry);
  const db = await openDatabase();
  if (!db) return;
  await new Promise(resolve => {
    try {
      const tx = db.transaction('responses', 'readwrite');
      tx.objectStore('responses').put(entry);
      tx.oncomplete = resolve;
      tx.onerror = resolve;
      tx.onabort = resolve;
    } catch {
      resolve();
    }
  });
}

function safeResponseMetadata(headers) {
  if (!headers?.get) return {};
  const metadata = {};
  for (const name of ['etag', 'x-vela-worker-version', 'x-vela-distribution-revision', 'x-vela-source', 'x-vela-upstream-revision', 'x-vela-content-sha256', 'x-vela-stale']) {
    const value = headers.get(name);
    if (value) metadata[name] = value;
  }
  return metadata;
}

export async function fetchTextCached(url, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const maxStaleMs = Number.isFinite(options.maxStaleMs)
    ? Math.max(0, options.maxStaleMs)
    : DEFAULT_SOURCE_CACHE_MAX_STALE_MS;
  try {
    const response = await (options.fetchImpl || fetch)(url, { cache: 'no-store', signal: options.signal });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const text = await response.text();
    if (!text.trim()) throw new Error('源返回空内容');
    if (typeof options.validate === 'function' && !options.validate(text)) {
      throw new Error(options.invalidMessage || '源内容格式无效');
    }
    const responseMetadata = safeResponseMetadata(response.headers);
    await writeSourceCache(url, text, { now, metadata: responseMetadata });
    return { text, fromCache: false, cacheAgeMs: 0, savedAt: now, responseMetadata };
  } catch (error) {
    const cached = await readSourceCacheEntry(url, { now });
    if (cached !== null && cached.ageMs <= maxStaleMs &&
      (typeof options.validate !== 'function' || options.validate(cached.text))) {
      return { text: cached.text, fromCache: true, error, cacheAgeMs: cached.ageMs, savedAt: cached.savedAt, responseMetadata: cached.metadata };
    }
    if (cached !== null || await readEntry(url)) await clearSourceCache(url);
    throw error;
  }
}

export async function clearSourceCache(key) {
  if (key === undefined) memory.clear();
  else memory.delete(key);
  const db = await openDatabase();
  if (!db) return;
  await new Promise(resolve => {
    try {
      const tx = db.transaction('responses', 'readwrite');
      const store = tx.objectStore('responses');
      if (key === undefined) store.clear();
      else store.delete(key);
      tx.oncomplete = resolve;
      tx.onerror = resolve;
      tx.onabort = resolve;
    } catch {
      resolve();
    }
  });
}
