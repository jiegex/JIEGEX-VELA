import http from 'node:http';

export function createFaultServer() {
  const server = http.createServer((req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    if (path === '/status/404') { res.writeHead(404).end('not found'); return; }
    if (path === '/status/504') { res.writeHead(504).end('gateway timeout'); return; }
    if (path === '/timeout') {
      setTimeout(() => { if (!res.destroyed) res.writeHead(200).end('late'); }, 1500);
      return;
    }
    if (path === '/stream-drop') {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'transfer-encoding': 'chunked' });
      res.write(Buffer.alloc(1024, 7));
      setTimeout(() => res.destroy(new Error('injected stream drop')), 40);
      return;
    }
    if (path === '/slow-first-frame') {
      setTimeout(() => { if (!res.destroyed) res.writeHead(200, { 'content-type': 'text/plain' }).end('first-frame'); }, 250);
      return;
    }
    if (path === '/ok') { res.writeHead(200).end('ok'); return; }
    res.writeHead(404).end('unknown fixture');
  });
  return {
    server,
    async listen() {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      return `http://127.0.0.1:${server.address().port}`;
    },
    async close() {
      await new Promise(resolve => server.close(resolve));
    }
  };
}
