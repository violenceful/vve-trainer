import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const routes = /^(?:index\.html|favicon\.ico|manifest\.webmanifest|assets\/(?:js|css)\/[a-z-]+\.(?:js|css)|assets\/icons\/[a-z0-9-]+\.(?:svg|png)|data\/[a-z-]+\.js)$/;
export function serve(port = 0) {
  const server = createServer(async (req, res) => {
    let path;
    try {
      path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
        .replace(/^\/(?:vve-trainer\/)?/, '') || 'index.html';
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (!routes.test(path)) {
      res.writeHead(404).end();
      return;
    }
    const file = resolve(root, path.split('/').join(sep));
    try {
      const info = await stat(file);
      res.writeHead(200, {
        'Content-Type': types[extname(path)] + '; charset=utf-8',
        'Content-Length': info.size
      });
      createReadStream(file).pipe(res);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((ok, fail) => {
    server.on('error', fail);
    server.listen(port, 'localhost', () => ok({
      address: 'http://localhost:' + server.address().port,
      close: () => server.close()
    }));
  });
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const listener = await serve(Number(process.argv[2] ?? 4173));
  console.log(listener.address);
}
