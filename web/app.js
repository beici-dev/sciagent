const $ = (id) => document.getElementById(id);
const statusEl = $('status');

async function api(path, opts) {
  const res = await fetch(path, opts);
  return res.json();
}

function setStatus(text, cls) {
  statusEl.textContent = text;
  statusEl.className = 'status ' + (cls || '');
}

async function survey() {
  const dir = $('dir').value.trim() || '.';
  const data = await api(`/api/survey?dir=${encodeURIComponent(dir)}`);
  if (data.error) { setStatus('survey failed: ' + data.error, 'bad'); return; }

  const byKind = {};
  for (const f of data.files) if (f.kind) byKind[f.kind] = (byKind[f.kind] || 0) + 1;
  $('formats').innerHTML = Object.entries(byKind)
    .map(([k, n]) => `<span class="chip">${k} ${n}</span>`).join('') ||
    '<span class="chip">no recognised formats</span>';

  $('files').innerHTML = data.files.slice(0, 120).map((f) => {
    const name = f.path.split(/[\\/]/).slice(-1)[0];
    return `<li><span class="kind">${f.kind || '·'}</span><span>${name}</span>` +
           `<span class="sz">${(f.size / 1024).toFixed(1)} KB</span></li>`;
  }).join('');
  setStatus(`${data.files.length} files, ${Object.keys(byKind).length} formats`, 'ok');
}

async function run() {
  const body = {
    dir: $('dir').value.trim() || '.',
    provider: $('provider').value,
    task: $('task').value.trim(),
  };
  $('out').textContent = 'running…';
  setStatus('running', '');
  const data = await api('/api/run', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  if (data.error) { $('out').textContent = 'error: ' + data.error; setStatus('failed', 'bad'); return; }
  $('out').textContent = data.text || '(no output)';
  setStatus(`${data.provider} done, formats seen: ${Object.keys(data.byKind || {}).join(', ') || 'none'}`, 'ok');
}

// Terminal over the same WebSocket the daemon speaks. This is the same protocol the CLI client
// uses, which is the point: one daemon, several front ends.
let ws = null;
let sessionId = 'web';

function connectTerminal() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ t: 'spawn', rid: 'spawn1', id: sessionId, shell: null, argv: null, cwd: '.' }));
  });
  ws.addEventListener('message', (ev) => {
    let msg; try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.t === 'ready') { setStatus(`connected, ${msg.platform}, ${msg.cpus} cpus`, 'ok'); }
    if (msg.t === 'output') { appendTerm(msg.data); }
    if (msg.t === 'exit') { appendTerm(`\n[session ended, code ${msg.code}]\n`); }
    if (msg.t === 'error') { appendTerm(`\n[error] ${msg.message}\n`); }
  });
  ws.addEventListener('close', () => setStatus('disconnected', 'bad'));
}

function appendTerm(text) {
  const el = $('term');
  el.textContent += text;
  el.scrollTop = el.scrollHeight;
}

$('survey').addEventListener('click', survey);
$('run').addEventListener('click', run);
$('cmd').addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter') return;
  const value = ev.target.value;
  ev.target.value = '';
  if (!ws || ws.readyState !== WebSocket.OPEN) { appendTerm('[not connected]\n'); return; }
  ws.send(JSON.stringify({ t: 'input', rid: 'i' + Date.now(), id: sessionId, data: value + '\r\n' }));
});

connectTerminal();
survey();