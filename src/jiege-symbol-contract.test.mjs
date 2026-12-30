import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const expected = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 100 100\" fill=\"none\" role=\"img\" aria-label=\"JIEGE\">\n  <!-- J -->\n  <path d=\"M29 31H37V51C37 59.5 31 64 22.5 64H15V55.5H22C26.5 55.5 29 53.5 29 49.5V39H15V31H29Z\" fill=\"currentColor\"/>\n  <!-- i -->\n  <rect x=\"45.5\" y=\"16\" width=\"9\" height=\"9\" rx=\"1\" fill=\"currentColor\"/>\n  <rect x=\"45.5\" y=\"31\" width=\"9\" height=\"33\" rx=\"1\" fill=\"currentColor\"/>\n  <!-- E (widened center gap for small-size clarity) -->\n  <path d=\"M85 31V39H71C70.5 41 70.2 42.5 70.1 44H81V51H70.1C70.2 52.5 70.5 54 71 55.5H85V64H73C64.5 64 60 58 60 47.5C60 37 64.5 31 73 31H85Z\" fill=\"currentColor\"/>\n  <!-- Smile arc -->\n  <path d=\"M20 71.5C32.5 87.5 67.5 87.5 80 71.5\" stroke=\"#E89B2D\" stroke-width=\"8.5\" stroke-linecap=\"butt\"/>\n</svg>\n";
const expectedBlobSha = "f062fb26e229112b21efa9e20bed3d79f23368e7";
test("JIEGE symbol remains byte-for-byte identical to the approved Git blob", async () => {
  const actualBytes = await readFile(new URL("../public/brand/jiege-symbol.svg", import.meta.url));
  const normalizedBytes = Buffer.from(actualBytes.toString("utf8").replace(/\r\n/g, "\n"), "utf8");
  const expectedBytes = Buffer.from(expected, "utf8");
  assert.deepEqual(normalizedBytes, expectedBytes, "SVG bytes differ after CRLF-to-LF normalization");
  const gitBlobHeader = Buffer.from(`blob ${normalizedBytes.length}\0`, "utf8");
  const actualBlobSha = createHash("sha1").update(Buffer.concat([gitBlobHeader, normalizedBytes])).digest("hex");
  assert.equal(actualBlobSha, expectedBlobSha, "Normalized SVG does not match the approved Git Blob SHA");
});
