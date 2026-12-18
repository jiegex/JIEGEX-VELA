import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("./main.js", import.meta.url), "utf8");

test("public Web UI contains no private LAN IPv4 address literals", () => {
  const privateIpv4 = /\b(?:10\.(?:\d{1,3}\.){2}\d{1,3}|192\.168\.(?:\d{1,3}\.)\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.(?:\d{1,3}\.)\d{1,3})\b/;
  assert.equal(privateIpv4.test(source), false, "Private LAN addresses must be entered by each user, never shipped in public code");
});

test("OpenList and WebDAV endpoints and mount paths are user-entered, not prefilled", () => {
  for (const id of ["cloud-api-url", "cloud-mount-path", "cloud-url"]) {
    const tag = source.match(new RegExp("<input[^>]*id=\"" + id + "\"[^>]*>"));
    assert.ok(tag, id + " input must exist");
    assert.doesNotMatch(tag[0], /\svalue=/i, id + " must not contain a user-specific default value");
  }
  assert.doesNotMatch(source, /cloud-mount-presets|<option value="\/(?:Baidu|Quark|115|OneDrive|Aliyun|Mobile)"/i,
    "Personal mount names must not be shipped as shared presets");
});

test("OpenList token and WebDAV credentials are not persisted by browser storage code", () => {
  assert.doesNotMatch(source, /localStorage\.(?:setItem|getItem)\([^)]*(?:cloud|openlist|webdav|token|password)/i);
  assert.match(source, /cloud-api-token'\)\.value=''/);
  assert.match(source, /cloud-password'\)\.value=''/);
});
