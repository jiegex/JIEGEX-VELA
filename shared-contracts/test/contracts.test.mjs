import test from "node:test";
import assert from "node:assert/strict";
import Ajv2020 from "ajv/dist/2020.js";
import { readFile } from "node:fs/promises";
import { assertSafeSyncEnvelope, mergeSyncRecords } from "../src/sync-merge.mjs";

const schemaDir = new URL("../schemas/", import.meta.url);
const load = async (name) => JSON.parse(await readFile(new URL(name, schemaDir), "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });
ajv.addSchema(await load("route.schema.json"));
const mediaValidator = ajv.compile(await load("media-item.schema.json"));
const liveValidator = ajv.compile(await load("live-channel.schema.json"));
const sourceValidator = ajv.compile(await load("source-config.schema.json"));
const historyValidator = ajv.compile(await load("watch-history.schema.json"));
const favoriteValidator = ajv.compile(await load("favorite.schema.json"));
const syncValidator = ajv.compile(await load("sync-envelope.schema.json"));
const route = { id: "route-1", sourceId: "source-1", label: "主线路", url: "https://media.example/live.m3u8", protocol: "HLS" };

test("合法全量样本：电影、电视剧、足球直播、短剧通过 schema", () => {
  const common = { schemaVersion: "1.0.0", routes: [route], updatedAtMs: 1797420000000 };
  const media = [
    { ...common, id: "movie-1", title: "哪吒之魔童闹海", year: 2025, contentType: "MOVIE" },
    { ...common, id: "series-1", title: "示例剧集", year: 2026, contentType: "SERIES", episodes: [{ id: "ep-1", title: "第1集", episodeNumber: 1 }] },
    { ...common, id: "short-1", title: "示例短剧", year: 2026, contentType: "SHORT_DRAMA" }
  ];
  for (const item of media) assert.equal(mediaValidator(item), true, JSON.stringify(mediaValidator.errors));
  const football = { schemaVersion: "1.0.0", id: "football-live-1", name: "足球赛事直播", groupId: "FOOTBALL", routes: [route], updatedAtMs: 1797420000000 };
  assert.equal(liveValidator(football), true, JSON.stringify(liveValidator.errors));
  const source = { schemaVersion: "1.0.0", id: "source-1", name: "测试源", kind: "CMS_JSON", enabled: true, config: { baseUrl: "https://api.example" }, createdAtMs: 1797420000000, updatedAtMs: 1797420000000, isDeleted: false };
  assert.equal(sourceValidator(source), true, JSON.stringify(sourceValidator.errors));
  const history = { schemaVersion: "1.0.0", id: "history-1", matchKey: "哪吒之魔童闹海_2025_1", title: "哪吒之魔童闹海", year: 2025, episodeIndex: 1, sourceId: "source-1", vodId: "vod-9", positionMs: 420000, completed: false, updatedAtMs: 1797420000000, isDeleted: false };
  assert.equal(historyValidator(history), true, JSON.stringify(historyValidator.errors));
  const favorite = { schemaVersion: "1.0.0", id: "favorite-1", contentId: "movie-1", title: "哪吒之魔童闹海", matchKey: "哪吒之魔童闹海_2025_0", updatedAtMs: 1797420000000, isDeleted: false };
  assert.equal(favoriteValidator(favorite), true, JSON.stringify(favoriteValidator.errors));
});

test("非法时间戳：秒级数值和 ISO 字符串均被拦截", () => {
  const base = { schemaVersion: "1.0.0", messageId: "m1", deviceId: "tv-1", entityType: "WATCH_HISTORY", entityId: "h1", operation: "UPSERT", updatedAtMs: 1797420000000, isDeleted: false, revision: 1, payload: {} };
  assert.equal(syncValidator({ ...base, updatedAtMs: 1797420000 }), false);
  assert.equal(syncValidator({ ...base, updatedAtMs: "2026-12-16T13:00:00Z" }), false);
});

test("安全红线：同步包拒绝明文密码、Token、Cookie 和授权字段", () => {
  const safe = { schemaVersion: "1.0.0", messageId: "m1", deviceId: "tv-1", entityType: "SOURCE_CONFIG", entityId: "s1", operation: "UPSERT", updatedAtMs: 1797420000000, isDeleted: false, revision: 1, payload: { name: "源", credentialRef: "secure-store:1", config: { baseUrl: "https://api.example" } } };
  assert.doesNotThrow(() => assertSafeSyncEnvelope(safe));
  for (const field of ["password", "accessToken", "cookie", "authorization"]) {
    assert.throws(() => assertSafeSyncEnvelope({ ...safe, payload: { [field]: "plain-text-secret" } }), /Sensitive field/);
  }
});

test("隐私红线：个人网盘源配置禁止进入跨设备同步", () => {
  const privateSource = { schemaVersion: "1.0.0", messageId: "m-private", deviceId: "tv-private", entityType: "SOURCE_CONFIG", entityId: "nas-1", operation: "UPSERT", updatedAtMs: 1797420000000, isDeleted: false, revision: 1, payload: { config: { url: "http://nas.lan:5244/dav" } } };
  assert.throws(() => assertSafeSyncEnvelope(privateSource), /device-local/);
});

test("冲突合并：设备 B 晚 10 毫秒修改覆盖设备 A 的离线旧删除", () => {
  const deletedA = { entityType: "WATCH_HISTORY", entityId: "h1", operation: "DELETE", isDeleted: true, updatedAtMs: 1000, revision: 8, deviceId: "device-a", messageId: "a-delete" };
  const modifiedB = { entityType: "WATCH_HISTORY", entityId: "h1", operation: "UPSERT", isDeleted: false, updatedAtMs: 1010, revision: 9, deviceId: "device-b", messageId: "b-update" };
  assert.equal(mergeSyncRecords(deletedA, modifiedB), modifiedB);
});

test("冲突合并：同毫秒按 revision、deviceId、messageId 稳定决胜", () => {
  const base = { entityType: "FAVORITE", entityId: "f1", updatedAtMs: 2000, revision: 2, deviceId: "device-a", messageId: "msg-a" };
  const higherRevision = { ...base, revision: 3, operation: "UPSERT", isDeleted: false };
  const higherDevice = { ...base, deviceId: "device-z", operation: "DELETE", isDeleted: true };
  assert.equal(mergeSyncRecords(base, higherRevision), higherRevision);
  assert.equal(mergeSyncRecords(base, higherDevice), higherDevice);
});
