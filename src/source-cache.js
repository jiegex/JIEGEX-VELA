const memory = new Map();
let databasePromise;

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

export async function readSourceCache(key) {
  if (memory.has(key)) return memory.get(key);
  const db = await openDatabase();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const request = db.transaction('responses', 'readonly').objectStore('responses').get(key);
      request.onsuccess = () => {
        const value = typeof request.result?.text === 'string' ? request.result.text : null;
        if (value !== null) memory.set(key, value);
        resolve(value);
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function writeSourceCache(key, text) {
  if (typeof text !== 'string' || !text.trim()) return;
  memory.set(key, text);
  const db = await openDatabase();
  if (!db) return;
  await new Promise(resolve => {
    try {
      const tx = db.transaction('responses', 'readwrite');
      tx.objectStore('responses').put({ key, text, savedAt: Date.now() });
      tx.oncomplete = resolve;
      tx.onerror = resolve;
      tx.onabort = resolve;
    } catch {
      resolve();
    }
  });
}

export async function fetchTextCached(url, options = {}) {
  try {
    const response = await (options.fetchImpl || fetch)(url, { cache: 'no-store', signal: options.signal });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const text = await response.text();
    if (!text.trim()) throw new Error('源返回空内容');
    if (typeof options.validate === 'function' && !options.validate(text)) {
      throw new Error(options.invalidMessage || '源内容格式无效');
    }
    await writeSourceCache(url, text);
    return { text, fromCache: false };
  } catch (error) {
    const cached = await readSourceCache(url);
    if (cached !== null && (typeof options.validate !== 'function' || options.validate(cached))) {
      return { text: cached, fromCache: true, error };
    }
    if (cached !== null) await clearSourceCache(url);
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
