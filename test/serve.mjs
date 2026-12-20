// Pure-Node checks for the dev server's request confinement (no browser).
import http from 'node:http';
import net from 'node:net';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHandler } from '../serve-handler.js';

const base = mkdtempSync(join(tmpdir(), 'solistation-serve-'));
const root = join(base, 'site');
const sibling = join(base, 'site-sibling');
mkdirSync(join(root, 'src'), { recursive: true });
mkdirSync(join(root, '.git'));
mkdirSync(sibling);
writeFileSync(join(root, 'index.html'), 'hi');
writeFileSync(join(root, '.git', 'config'), 'secret');
writeFileSync(join(sibling, 'secret.txt'), 'secret');
writeFileSync(join(base, 'outside.txt'), 'secret');
symlinkSync(join(base, 'outside.txt'), join(root, 'link.txt'));

const srv = http.createServer(createHandler(root));
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;

// Raw socket request so malformed targets reach the server unmodified.
const raw = (line) => new Promise((resolve) => {
  const s = net.connect(port, '127.0.0.1', () => s.write(`${line}\r\nHost: x\r\nConnection: close\r\n\r\n`));
  let data = '';
  s.on('data', (d) => { data += d; });
  s.on('close', () => resolve(data));
});
const status = (d) => Number(d.split(' ')[1]);

let failed = 0;
const check = (name, ok) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); };

check('serves index', status(await raw('GET / HTTP/1.1')) === 200);
check('sibling traversal 403', status(await raw('GET /..%2fsite-sibling/secret.txt HTTP/1.1')) === 403);
check('symlink escape 403', status(await raw('GET /link.txt HTTP/1.1')) === 403);
check('dotfile 403', status(await raw('GET /.git/config HTTP/1.1')) === 403);
const redir = await raw('GET /%2fevil.example%2f..%2fsrc HTTP/1.1');
check('no open redirect', status(redir) === 302 && /\r\nLocation: \/src\/\r\n/.test(redir));
check('bad percent-escape 400', status(await raw('GET /%E0%A4%A HTTP/1.1')) === 400);
check('bad authority 400', status(await raw('GET //[::1 HTTP/1.1')) === 400);
check('NUL byte 400', status(await raw('GET /%00 HTTP/1.1')) === 400);
check('POST 405', status(await raw('POST / HTTP/1.1')) === 405);
const head = await raw('HEAD / HTTP/1.1');
check('HEAD has no body', status(head) === 200 && head.endsWith('\r\n\r\n'));
check('still alive', status(await raw('GET / HTTP/1.1')) === 200);

srv.close();
rmSync(base, { recursive: true, force: true });
if (failed) { console.error(`${failed} serve check(s) failed`); process.exit(1); }
