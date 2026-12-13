// The wire protocol. One JSON object per message, a `t` field discriminates.
//
// Keeping the protocol in one file with the type list written out is what makes the daemon
// testable without a client: a test can drive the server with plain objects.

export const CLIENT = {
  SPAWN: 'spawn',        // { rid, id, shell?, cwd?, argv? }
  INPUT: 'input',        // { rid, id, data }
  RESIZE: 'resize',      // { rid, id, cols, rows }
  KILL: 'kill',          // { rid, id }
  LIST: 'list',          // {}
  FS_READ: 'fs.read',    // { rid, path }
  FS_WRITE: 'fs.write',  // { rid, path, data }
  FS_LIST: 'fs.list',    // { rid, path }
  EXEC: 'exec',          // { rid, argv, cwd?, timeoutMs? }
  PING: 'ping',          // {}
};

export const SERVER = {
  READY: 'ready',        // { pid, platform, cwd }
  OUTPUT: 'output',      // { rid, id, data }
  EXIT: 'exit',          // { id, code }
  SESSIONS: 'sessions',  // { list }
  FS_RESULT: 'fs.result',// { id, ok, data?, error? }
  EXEC_RESULT: 'exec.result', // { id, ok, code, stdout, stderr }
  ERROR: 'error',        // { id?, message }
  PONG: 'pong',          // { at }
};

// Two identifiers, deliberately spelled differently.
//
//   rid  correlates a request with its one reply. Client-supplied, opaque to the server.
//   id   names a session, a file handle, a process. The server acts on it.
//
// They were once both called `id`, and a request that carried a session name silently overwrote
// its own correlation id, so the caller never matched the reply and waited for a timeout.
// Streams (output, exit) carry the session `id` and arrive zero or more times.
export const RESULT_OF = {
  [CLIENT.FS_READ]: SERVER.FS_RESULT,
  [CLIENT.FS_WRITE]: SERVER.FS_RESULT,
  [CLIENT.FS_LIST]: SERVER.FS_RESULT,
  [CLIENT.EXEC]: SERVER.EXEC_RESULT,
  [CLIENT.LIST]: SERVER.SESSIONS,
  [CLIENT.PING]: SERVER.PONG,
};