import assert from "node:assert/strict";

const targets = await fetch("http://127.0.0.1:9229/json").then(response => response.json());
const page = targets.find(target => target.type === "page" && target.title === "VELA");
assert.ok(page?.webSocketDebuggerUrl, "VELA DevTools page target with exact title is missing");
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
  setTimeout(() => reject(new Error("DevTools WebSocket connection timed out")), 5000);
});
const state = await new Promise((resolve, reject) => {
  const id = 1;
  const timeout = setTimeout(() => reject(new Error("Brand/title evaluation timed out")), 8000);
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.id !== id) return;
    clearTimeout(timeout);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result?.result?.value);
  });
  const expression = `(async () => {
    const img = document.querySelector("img.brand-logo");
    if (img && !img.complete) await new Promise(resolve => {
      img.addEventListener("load", resolve, { once: true });
      img.addEventListener("error", resolve, { once: true });
      setTimeout(resolve, 5000);
    });
    return { title: document.title, imageExists: !!img, complete: img?.complete === true,
      naturalWidth: img?.naturalWidth || 0, src: img?.getAttribute("src") || "" };
  })()`;
  socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { awaitPromise: true, returnByValue: true, expression } }));
});
socket.close();
assert.equal(state.title, "VELA", `Unexpected document title: ${JSON.stringify(state)}`);
assert.ok(state.imageExists, "VELA app icon img element is missing");
assert.ok(state.complete === true && state.naturalWidth > 0, `VELA app icon failed in Electron file://: ${JSON.stringify(state)}`);
console.log("WINDOW_TITLE:", state.title);
console.log("IMAGE_ASSERTION:", `img.complete === true && img.naturalWidth > 0`, state.complete, state.naturalWidth);
console.log("VELA_APP_ICON:", state.src);
