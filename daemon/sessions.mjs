// Session management: spawn a shell or a bare argv, stream its output, kill it cleanly.
//
// A real PTY is unavailable without a native module, so this uses pipes. The difference a user
// notices is that interactive full-screen programs do not work; for running commands and reading
// output, which is what an agent does, it is the same thing.
import { spawn } from 'node:child_process';
import os from 'node:os';

const sessions = new Map();

export function defaultShell() {
  if (process.platform === 'win32') return process.env.COMSPEC || 'cmd.exe';
  return process.env.SHELL || '/bin/sh';
}

export function spawnSession(onOutput, onExit, opts = {}) {
  const { id, cwd = process.cwd(), argv = null, shell = null } = opts;
  if (sessions.has(id)) throw new Error(`session ${id} exists`);

  const useShell = shell !== false && argv === null;
  const command = argv ? argv[0] : (shell || defaultShell());
  const args = argv ? argv.slice(1) : [];

  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, TERM: 'xterm-256color' },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  const record = { id, child, startedAt: Date.now(), cwd, command };
  sessions.set(id, record);

  const forward = (stream, channel) => (chunk) => onOutput(id, chunk.toString('utf8'), channel);
  child.stdout.on('data', forward(child.stdout, 'stdout'));
  child.stderr.on('data', forward(child.stderr, 'stderr'));

  child.on('exit', (code, signal) => {
    sessions.delete(id);
    onExit(id, code, signal);
  });
  child.on('error', (err) => {
    sessions.delete(id);
    onOutput(id, `[sciagent] spawn failed: ${err.message}\n`, 'stderr');
    onExit(id, -1, null);
  });

  return { id, pid: child.pid, command, cwd };
}

export function input(id, data) {
  const s = sessions.get(id);
  if (!s) throw new Error(`no session ${id}`);
  s.child.stdin.write(data);
}

export function kill(id) {
  const s = sessions.get(id);
  if (!s) return false;
  try {
    if (process.platform === 'win32') {
      // taskkill takes the whole tree; killing the shell alone leaves children running on Windows
      spawn('taskkill', ['/pid', String(s.child.pid), '/t', '/f'], { windowsHide: true });
    } else {
      s.child.kill('SIGTERM');
    }
  } catch { /* already dead */ }
  sessions.delete(id);
  return true;
}

export function list() {
  return [...sessions.values()].map(({ id, command, cwd, startedAt, child }) => ({
    id, command, cwd, startedAt, pid: child.pid,
  }));
}

export function killAll() {
  for (const id of [...sessions.keys()]) kill(id);
}

export function hostInfo() {
  return {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    cpus: os.cpus().length,
    memoryGB: Math.round(os.totalmem() / 1024 ** 3),
    home: os.homedir(),
    cwd: process.cwd(),
    pid: process.pid,
  };
}