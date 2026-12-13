// Drives the local Claude Code CLI in print mode and streams its output.
//
// The CLI is invoked through cmd.exe on Windows because the npm shim is a .ps1, and the machine's
// execution policy blocks PowerShell scripts. Going through the .cmd wrapper works regardless.
import { spawn } from 'node:child_process';
import { register } from './provider.mjs';

const isWin = process.platform === 'win32';

function commandFor(cliPath) {
  if (isWin) return { cmd: 'cmd', args: ['/c', cliPath] };
  return { cmd: cliPath, args: [] };
}

register('claude-cli', (options = {}) => ({
  name: 'claude-cli',
  cliPath: options.cliPath || (isWin ? 'D:\\tools\\npm\\claude.cmd' : 'claude'),

  async *run({ prompt, cwd, system, timeoutMs = 180000 }) {
    const { cmd, args } = commandFor(this.cliPath);
    const argv = [...args, '-p', prompt];
    if (system) argv.push('--append-system-prompt', system);

    const child = spawn(cmd, argv, {
      cwd,
      env: { ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const queue = [];
    let finished = false;
    let failure = null;

    const push = (ev) => queue.push(ev);
    child.stdout.on('data', (b) => push({ type: 'text', text: b.toString('utf8') }));
    child.stderr.on('data', (b) => push({ type: 'text', text: b.toString('utf8') }));
    child.on('error', (err) => { failure = err; finished = true; });
    child.on('exit', (code) => { finished = true; push({ type: 'done', data: { code } }); });

    const killer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* gone */ }
      failure = new Error(`claude-cli timed out after ${timeoutMs} ms`);
      finished = true;
    }, timeoutMs);

    try {
      while (!finished || queue.length) {
        if (queue.length) { yield queue.shift(); continue; }
        await new Promise((r) => setTimeout(r, 25));
      }
      if (failure) throw failure;
    } finally {
      clearTimeout(killer);
    }
  },
}));