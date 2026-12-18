const SECRET_KEY = /(password|passwd|token|secret|cookie|authorization|api[_-]?key|access[_-]?key)/i;

export function assertSafeSyncEnvelope(value, path = "$") {
  if (path === "$" && value && typeof value === "object" && value.entityType === "SOURCE_CONFIG") {
    throw new Error("Private source configurations are device-local and must never enter cross-device sync");
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertSafeSyncEnvelope(item, `${path}[${index}]`));
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) throw new Error(`Sensitive field is not allowed in sync data: ${path}.${key}`);
    assertSafeSyncEnvelope(child, `${path}.${key}`);
  }
}

export function compareSyncVersions(a, b) {
  for (const key of ["updatedAtMs", "revision"]) {
    const delta = Number(a[key]) - Number(b[key]);
    if (delta !== 0) return Math.sign(delta);
  }
  for (const key of ["deviceId", "messageId"]) {
    const left = String(a[key] ?? ""), right = String(b[key] ?? "");
    if (left !== right) return left > right ? 1 : -1;
  }
  return 0;
}

export function mergeSyncRecords(local, incoming) {
  if (!local) return incoming;
  if (!incoming) return local;
  if (local.entityId !== incoming.entityId || local.entityType !== incoming.entityType) {
    throw new Error("Cannot merge different sync entities");
  }
  return compareSyncVersions(incoming, local) > 0 ? incoming : local;
}
