// Minimal RFC 6455 server, no dependencies.
// Node has no built-in WebSocket server, and adding one via npm is a heavier dependency than the
// protocol is worth: the framing is short and this way the daemon installs nothing.
import crypto from 'node:crypto';
import http from 'node:http';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

// Upgraded sockets are invisible to http.Server#close, so they are tracked here and torn down
// explicitly. Without this, a server can never be shut down from inside the process that started it.
const live = new Set();

function accept(key) {
  return crypto.createHash('sha1').update(key + GUID).digest('base64');
}

function encodeFrame(payload, opcode = 0x1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, data]);
}

export class Connection {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.open = true;
    this.handlers = { message: [], close: [] };
    socket.on('data', (chunk) => this._consume(chunk));
    socket.on('close', () => this._closed());
    socket.on('error', () => this._closed());
  }

  on(event, fn) { this.handlers[event]?.push(fn); }

  _closed() {
    live.delete(this);
    if (!this.open) return;
    this.open = false;
    for (const fn of this.handlers.close) fn();
  }

  _consume(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (this.buffer.length < 4) return;
        len = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.buffer.length < 10) return;
        len = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + len) return;

      let payload = this.buffer.subarray(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      }
      this.buffer = this.buffer.subarray(offset + maskLen + len);

      if (opcode === 0x8) { this.close(); return; }
      if (opcode === 0x9) { this.socket.write(encodeFrame(payload, 0xa)); continue; }
      if (opcode === 0x1) {
        for (const fn of this.handlers.message) fn(payload.toString('utf8'));
      }
    }
  }

  send(text) {
    if (!this.open) return;
    try { this.socket.write(encodeFrame(text)); } catch { this._closed(); }
  }

  sendJSON(obj) { this.send(JSON.stringify(obj)); }

  close() {
    if (!this.open) return;
    try { this.socket.write(encodeFrame(Buffer.alloc(0), 0x8)); } catch { /* already gone */ }
    try { this.socket.end(); } catch { /* already gone */ }
    this._closed();
  }
}

export function createServer(onConnection, httpHandler = null) {
  const server = http.createServer((req, res) => {
    if (httpHandler) { httpHandler(req, res); return; }
    res.writeHead(426, { 'content-type': 'text/plain' });
    res.end('websocket only\n');
  });
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) { socket.destroy(); return; }
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept(key)}\r\n\r\n`
    );
    const conn = new Connection(socket);
    live.add(conn);
    onConnection(conn, req);
  });
  return server;
}

export function closeAll() {
  for (const conn of [...live]) {
    try { conn.socket.destroy(); } catch { /* already gone */ }
    conn._closed();
  }
  live.clear();
}