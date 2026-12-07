import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build } from './build.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const dir = process.argv.includes('--preview') ? path.join(root, 'dist') : await build({ demo: process.argv.includes('--demo') });
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const port = Number(process.env.PORT || 5173);
const host = '127.0.0.1';
createServer(async (req, res) => { try {
    if (!['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(405);
        res.end();
        return;
    }
    let url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (url === '/')
        url = '/index.html';
    const file = path.resolve(dir, '.' + url);
    if (!file.startsWith(dir + path.sep))
        throw Error('invalid path');
    if (!(await stat(file)).isFile())
        throw Error('not file');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : body);
}
catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
} }).listen(port, host, () => console.log(`Откройте http://${host}:${port} в браузере. Ctrl+C — остановка.`));
