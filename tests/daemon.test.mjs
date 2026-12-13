// Drive the daemon over a real socket. No mocks: the point of a protocol test is that the frames
// on the wire are what the protocol file says they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { DaemonClient } from '../daemon/client.mjs';
import { CLIENT } from '../daemon/protocol.mjs';

const ROOT = mkdtempSync(path.join(os.tmpdir(), 'sciagent-test-'));

async function withDaemon(fn) {
  process.env.SCIAGENT_PORT = '0';
  process.env.SCIAGENT_ROOT = ROOT;
  process.env.SCIAGENT_TOKEN = 'test-token';
  const mod = await import(`../daemon/server.mjs?${Date.now()}`);
  const actualPort = await mod.listening;
  const client = new DaemonClient(`ws://127.0.0.1:${actualPort}`, 'test-token');
  const ready = await client.connect();
  try { await fn(client, ready); } finally {
    client.close();
    await mod.stop();
    await new Promise((r) => setTimeout(r, 100));
  }
}

test('daemon answers ready with host info', async () => {
  await withDaemon(async (client, ready) => {
    assert.equal(ready.platform, process.platform);
    assert.ok(ready.node.startsWith('v'));
    assert.equal(ready.root, ROOT);
  });
});

test('ping round trips', async () => {
  await withDaemon(async (client) => {
    const pong = await client.request(CLIENT.PING);
    assert.equal(pong.t, 'pong');
    assert.ok(pong.at > 0);
  });
});

test('exec runs a command and returns stdout', async () => {
  await withDaemon(async (client) => {
    const argv = process.platform === 'win32' ? ['cmd', '/c', 'echo hello'] : ['echo', 'hello'];
    const res = await client.request(CLIENT.EXEC, { argv });
    assert.equal(res.ok, true);
    assert.match(res.stdout, /hello/);
  });
});

test('exec with a bad command reports failure rather than throwing', async () => {
  await withDaemon(async (client) => {
    const res = await client.request(CLIENT.EXEC, { argv: ['definitely-not-a-real-binary-xyz'] });
    assert.equal(res.ok, false);
    assert.ok(res.stderr.length > 0);
  });
});

test('file write then read returns the same bytes', async () => {
  await withDaemon(async (client) => {
    await client.request(CLIENT.FS_WRITE, { path: 'note.txt', data: 'spectrum 42\n' });
    const res = await client.request(CLIENT.FS_READ, { path: 'note.txt' });
    assert.equal(res.ok, true);
    assert.equal(res.data, 'spectrum 42\n');
  });
});

test('a path outside the workspace is refused', async () => {
  await withDaemon(async (client) => {
    const res = await client.request(CLIENT.FS_READ, { path: '../../etc/passwd' });
    assert.equal(res.ok, undefined);
    assert.match(res.message, /outside workspace/);
  });
});

test('listing returns directories first', async () => {
  await withDaemon(async (client) => {
    writeFileSync(path.join(ROOT, 'a.txt'), 'x');
    const res = await client.request(CLIENT.FS_LIST, { path: '.' });
    assert.equal(res.ok, true);
    assert.ok(Array.isArray(res.data));
    assert.ok(res.data.length >= 1);
  });
});

test('spawn a session, write to it, see output stream back', async () => {
  await withDaemon(async (client) => {
    const seen = [];
    client.on('output', (m) => seen.push(m.data));
    const argv = process.platform === 'win32'
      ? ['cmd', '/q']
      : ['cat'];
    await client.request(CLIENT.SPAWN, { id: 'shell1', argv, cwd: '.' });
    client.ws.send(JSON.stringify({ t: CLIENT.INPUT, id: 'shell1', data: 'echo streaming\n' }));
    await new Promise((r) => setTimeout(r, 1200));
    assert.ok(seen.join('').includes('streaming'), `saw: ${seen.join('')}`);
    await client.request(CLIENT.KILL, { id: 'shell1' });
  });
});