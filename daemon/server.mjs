// The daemon. Listens on a local port, speaks the protocol in protocol.mjs.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { createServer, closeAll } from './ws.mjs';
import { createReadStream } from 'node:fs';
import { surveyDirectory, runTask } from '../agent/bridge.mjs';
import { CLIENT, SERVER } from './protocol.mjs';
import * as sessions from './sessions.mjs';

const PORT = Number(process.env.SCIAGENT_PORT ?? 7788);  // 0 means an ephemeral port
const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const HOST = process.env.SCIAGENT_HOST || '127.0.0.1';
const TOKEN = process.env.SCIAGENT_TOKEN || null;
const ROOT = path.resolve(process.env.SCIAGENT_ROOT || process.cwd());

function insideRoot(target) {
  const resolved = path.resolve(target);
  return resolved === ROOT || resolved.startsWith(ROOT + path.sep);
}

function guardPath(p) {
  const resolved = path.resolve(ROOT, p ?? '.');
  if (!insideRoot(resolved)) throw new Error(`path outside workspace: ${resolved}`);
  return resolved;
}

function runExec(argv, cwd, timeoutMs) {
  return new Promise((resolve) => {
    execFile(argv[0], argv.slice(1), {
      cwd: cwd ? guardPath(cwd) : ROOT,
      timeout: timeoutMs ?? 60000,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        code: err?.code ?? 0,
        stdout: stdout?.toString() ?? '',
        // an empty string is falsy for this purpose: when the command never started, the useful
        // message is in err, not in the empty stderr the runtime hands back
        stderr: (stderr?.toString() || (err ? err.message : '')),
      });
    });
  });
}

// Every reply echoes the request id. A message that forgets it leaves the caller waiting for a
// timeout, which looks like a hang rather than the bug it is, so the id is added in one place.
function reply(conn, rid, body) {
  conn.sendJSON({ ...body, rid });
}

// Static files and a tiny JSON API share the port with the WebSocket. A separate server would mean
// a second origin and a CORS policy for no benefit.
async function handleHttp(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const send = (code, body, type = 'application/json') => {
    res.writeHead(code, { 'content-type': type });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };

  if (url.pathname === '/api/survey') {
    const dir = url.searchParams.get('dir') || ROOT;
    try {
      const resolved = path.resolve(ROOT, dir);
      if (!insideRoot(resolved)) return send(403, { error: 'outside workspace' });
      return send(200, { dir: resolved, files: surveyDirectory(resolved) });
    } catch (err) { return send(500, { error: err.message }); }
  }

  if (url.pathname === '/api/run' && req.method === 'POST') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
    catch { return send(400, { error: 'malformed json' }); }
    try {
      const result = await runTask({
        task: body.task || 'Describe this workspace.',
        dir: path.resolve(ROOT, body.dir || '.'),
        provider: body.provider || 'echo',
      });
      return send(200, { provider: result.provider, text: result.text,
                         byKind: result.context.byKind, prompt: result.prompt });
    } catch (err) { return send(500, { error: err.message }); }
  }

  const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
  const file = path.resolve(WEB_DIR, rel);
  if (!file.startsWith(WEB_DIR)) return send(403, 'forbidden', 'text/plain');
  try {
    const stat = await fsStat(file);
    if (!stat.isFile()) throw new Error('not a file');
  } catch { return send(404, 'not found', 'text/plain'); }

  const ext = path.extname(file);
  const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
                 '.css': 'text/css; charset=utf-8', '.json': 'application/json',
                 '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream';
  res.writeHead(200, { 'content-type': type });
  createReadStream(file).pipe(res);
}

const fsStat = (p) => import('node:fs/promises').then((m) => m.stat(p));

const server = createServer((conn, req) => {
  if (TOKEN) {
    // The browser-compatible WebSocket client Node ships cannot set request headers, so a token
    // has to be accepted from the query string as well. Both forms are checked; neither is weaker.
    const url = new URL(req.url, 'http://localhost');
    const header = req.headers['authorization'] || '';
    const provided = header === `Bearer ${TOKEN}` ? TOKEN : url.searchParams.get('token');
    if (provided !== TOKEN) {
      conn.sendJSON({ t: SERVER.ERROR, message: 'unauthorized' });
      conn.close();
      return;
    }
  }

  conn.on('close', () => {
    // sessions outlive a dropped connection on purpose: a reconnect should reattach, not restart
  });

  conn.sendJSON({ t: SERVER.READY, ...sessions.hostInfo(), root: ROOT });

  conn.on('message', async (text) => {
    let msg;
    try { msg = JSON.parse(text); } catch {
      conn.sendJSON({ t: SERVER.ERROR, message: 'malformed json' });
      return;
    }
    const { t, rid, id } = msg;

    try {
      switch (t) {
        case CLIENT.PING:
          // every reply carries the request id; without it the caller waits forever
          reply(conn, rid, { t: SERVER.PONG, at: Date.now() });
          return;

        case CLIENT.LIST:
          reply(conn, rid, { t: SERVER.SESSIONS, list: sessions.list() });
          return;

        case CLIENT.SPAWN: {
          const info = sessions.spawnSession(
            (sid, data, channel) => conn.sendJSON({ t: SERVER.OUTPUT, id: sid, data, channel }),
            (sid, code, signal) => conn.sendJSON({ t: SERVER.EXIT, id: sid, code, signal }),
            { id: id || `s${Date.now()}`, cwd: msg.cwd ? guardPath(msg.cwd) : ROOT,
              argv: msg.argv ?? null, shell: msg.shell ?? null },
          );
          reply(conn, rid, { t: SERVER.SESSIONS, list: sessions.list(), started: info });
          return;
        }

        case CLIENT.INPUT:
          sessions.input(msg.id, msg.data);
          return;

        case CLIENT.KILL:
          reply(conn, rid, { t: SERVER.SESSIONS, list: sessions.list(), killed: sessions.kill(msg.id) });
          return;

        case CLIENT.FS_READ: {
          const p = guardPath(msg.path);
          const data = await readFile(p, 'utf8');
          reply(conn, rid, { t: SERVER.FS_RESULT, ok: true, path: p, data });
          return;
        }

        case CLIENT.FS_WRITE: {
          const p = guardPath(msg.path);
          await writeFile(p, msg.data ?? '', 'utf8');
          reply(conn, rid, { t: SERVER.FS_RESULT, ok: true, path: p });
          return;
        }

        case CLIENT.FS_LIST: {
          const p = guardPath(msg.path);
          const entries = await readdir(p, { withFileTypes: true });
          const rows = await Promise.all(entries.map(async (e) => {
            const full = path.join(p, e.name);
            let size = 0;
            try { size = (await stat(full)).size; } catch { /* vanished */ }
            return { name: e.name, dir: e.isDirectory(), size };
          }));
          reply(conn, rid, { t: SERVER.FS_RESULT, ok: true, path: p,
                          data: rows.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)) });
          return;
        }

        case CLIENT.EXEC: {
          const result = await runExec(msg.argv, msg.cwd, msg.timeoutMs);
          reply(conn, rid, { t: SERVER.EXEC_RESULT, ...result });
          return;
        }

        default:
          conn.sendJSON({ t: SERVER.ERROR, rid, message: `unknown message type: ${t}` });
      }
    } catch (err) {
      conn.sendJSON({ t: SERVER.ERROR, rid, message: err.message });
    }
  });
}, handleHttp);

// A test that hardcodes a port races every other test and every zombie left by a killed run.
// Listening on 0 and reporting the port back removes the race rather than working around it.
export const listening = new Promise((resolve) => {
  server.listen(PORT, HOST, () => {
    const actual = server.address().port;
    console.log(`[sciagent] listening ws://${HOST}:${actual}  root=${ROOT}`);
    resolve(actual);
  });
});

// Exported so a test can shut the listener down and let the event loop drain. A server that can
// only be stopped by killing the process cannot be tested in the same process it starts in.
export function stop() {
  sessions.killAll();
  closeAll();
  return new Promise((resolve) => {
    server.close(() => resolve());
    // http.Server#close waits for connections; closeAll already destroyed them, but a socket the
    // client opened microseconds ago can still be mid-handshake, so the promise must not depend
    // on that race resolving in our favour.
    setTimeout(resolve, 300);
  });
}

export function port() { return server.address()?.port ?? null; }

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    sessions.killAll();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500);
  });
}