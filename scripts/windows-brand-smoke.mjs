import assert from "node:assert/strict";

const targets = await fetch("http://127.0.0.1:9229/json").then(response => response.json());
const page = targets.find(target => target.type === "page" && /VELA/.test(target.title));
assert.ok(page?.webSocketDebuggerUrl, "VELA DevTools page target is missing");

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
  setTimeout(() => reject(new Error("DevTools WebSocket connection timed out")), 5000);
});

const imageState = await new Promise((resolve, reject) => {
  const id = 1;
  const timeout = setTimeout(() => reject(new Error("Brand image evaluation timed out")), 8000);
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.id !== id) return;
    clearTimeout(timeout);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result?.result?.value);
  });
  const expression = `(async () => {
    const img = document.querySelector("img.brand-logo");
    if (!img) return { exists: false, complete: false, naturalWidth: 0, src: "" };
    if (!img.complete) await new Promise(resolve => {
      img.addEventListener("load", resolve, { once: true });
      img.addEventListener("error", resolve, { once: true });
      setTimeout(resolve, 5000);
    });
    return { exists: true, complete: img.complete, naturalWidth: img.naturalWidth, src: img.getAttribute("src") };
  })()`;
  socket.send(JSON.stringify({
    id,
    method: "Runtime.evaluate",
    params: { awaitPromise: true, returnByValue: true, expression }
  }));
});

socket.close();
assert.ok(imageState?.exists, "VELA brand logo img element is missing");
assert.ok(imageState.complete === true && imageState.naturalWidth > 0,
  `VELA brand SVG failed to load: ${JSON.stringify(imageState)}`);
console.log("VELA brand SVG loaded:", imageState.src, "naturalWidth=", imageState.naturalWidth);
