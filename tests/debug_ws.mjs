import { createServer } from 'node:http';
import { createServer as mkWS, closeAll } from '../daemon/ws.mjs';

const srv = mkWS((conn, req) => {
  console.log('  [srv] upgrade received, key =', req.headers['sec-websocket-key']);
  conn.on('message', (m) => { console.log('  [srv] msg:', m); conn.sendJSON({ t: 'pong', at: Date.now() }); });
  conn.sendJSON({ t: 'ready', pid: process.pid });
  console.log('  [srv] ready sent');
});
srv.listen(0, '127.0.0.1', () => {
  const port = srv.address().port;
  console.log('  [srv] listening', port);
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  const timer = setTimeout(() => { console.log('  [cli] TIMEOUT, readyState =', ws.readyState); process.exit(1); }, 4000);
  ws.addEventListener('open', () => { console.log('  [cli] open'); ws.send(JSON.stringify({ t: 'ping' })); });
  ws.addEventListener('message', (e) => console.log('  [cli] message:', String(e.data)));
  ws.addEventListener('close', () => console.log('  [cli] close'));
  ws.addEventListener('error', (e) => console.log('  [cli] error:', e.message ?? e.type));
  setTimeout(() => { clearTimeout(timer); closeAll(); srv.close(); process.exit(0); }, 3000);
});