// A client for the daemon protocol, used by the tests and by the bridge.
// Node 22 ships a WebSocket client, so this needs no dependency either.
import { CLIENT, SERVER } from './protocol.mjs';

export class DaemonClient {
  constructor(url = 'ws://127.0.0.1:7788', token = null) {
    // Node's built-in WebSocket has no headers option, so the token rides in the query string.
    this.url = token ? `${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}` : url;
    this.token = token;
    this.ws = null;
    this.seq = 0;
    this.pending = new Map();
    this.streams = { output: [], exit: [], ready: [] };
  }

  connect(timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error('connect timeout')), timeoutMs);
      ws.addEventListener('open', () => { /* wait for ready */ });
      ws.addEventListener('error', (e) => { clearTimeout(timer); reject(new Error('connect failed')); });
      ws.addEventListener('message', (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.t === SERVER.READY) { clearTimeout(timer); for (const fn of this.streams.ready) fn(msg); resolve(msg); }
        else if (msg.t === SERVER.OUTPUT) { for (const fn of this.streams.output) fn(msg); }
        else if (msg.t === SERVER.EXIT) { for (const fn of this.streams.exit) fn(msg); }
        else if (msg.rid != null && this.pending.has(msg.rid)) {
          const { resolve: r } = this.pending.get(msg.rid);
          this.pending.delete(msg.rid);
          r(msg);
        }
      });
      ws.addEventListener('close', () => { this.ws = null; });
    });
  }

  on(event, fn) { this.streams[event]?.push(fn); }

  request(type, payload = {}) {
    const rid = `r${++this.seq}`;
    const body = JSON.stringify({ t: type, rid, ...payload });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(rid); reject(new Error(`${type} timeout`)); }, 60000);
      this.pending.set(rid, { resolve: (m) => { clearTimeout(timer); resolve(m); } });
      this.ws.send(body);
    });
  }

  close() { try { this.ws?.close(); } catch { /* already closed */ } }
}