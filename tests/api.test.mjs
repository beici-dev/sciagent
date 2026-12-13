// The HTTP surface, exercised over a real socket.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

async function withServer(fn) {
  process.env.SCIAGENT_PORT = '0';
  process.env.SCIAGENT_ROOT = path.join(HERE, 'fixtures');
  const mod = await import(`../daemon/server.mjs?${Date.now()}`);
  const port = await mod.listening;
  try { await fn(`http://127.0.0.1:${port}`, mod); }
  finally { await mod.stop(); await new Promise((r) => setTimeout(r, 100)); }
}

test('the root serves the app shell', async () => {
  await withServer(async (base) => {
    const res = await fetch(base + '/');
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /sciagent/);
    assert.match(html, /app\.js/);
  });
});

test('static assets are served with the right content type', async () => {
  await withServer(async (base) => {
    const css = await fetch(base + '/style.css');
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type'), /text\/css/);
  });
});

test('survey api lists the workspace', async () => {
  await withServer(async (base) => {
    const res = await fetch(base + '/api/survey?dir=.');
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(data.files));
    assert.ok(data.files.some((f) => f.kind === 'gaussian'));
  });
});

test('survey refuses a directory outside the workspace', async () => {
  await withServer(async (base) => {
    const res = await fetch(base + '/api/survey?dir=../../../');
    assert.equal(res.status, 403);
  });
});

test('run api drives the bridge and returns recognised formats', async () => {
  await withServer(async (base) => {
    const res = await fetch(base + '/api/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ task: 'summarise', dir: '.', provider: 'echo' }),
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.provider, 'echo');
    assert.match(data.text, /Recognised scientific formats/);
    assert.ok(data.byKind.gaussian >= 1);
  });
});

test('run api reports a provider failure as a 500 with a message', async () => {
  await withServer(async (base) => {
    const res = await fetch(base + '/api/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ task: 'x', dir: '.', provider: 'nope' }),
    });
    assert.equal(res.status, 500);
    const data = await res.json();
    assert.match(data.error, /unknown provider/);
  });
});

test('a missing static file is a 404, not a crash', async () => {
  await withServer(async (base) => {
    const res = await fetch(base + '/nope.js');
    assert.equal(res.status, 404);
  });
});