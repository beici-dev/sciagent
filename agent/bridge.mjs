// The bridge joins the three capabilities: it reads files with the format layer, runs commands
// through the daemon's session model, and asks a provider for the reasoning.
//
// What makes it useful rather than a chat wrapper is that the model is handed a *summary* of a file
// rather than its bytes. A 400 MB Gaussian archive does not fit in a prompt; its energies and
// geometry do.
import path from 'node:path';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import './echo.mjs';
import './claude-cli.mjs';
import { create, collect } from './provider.mjs';
import { summary } from '../formats/index.mjs';

const SKIP_DIRS = new Set(['node_modules', '.git', '__pycache__', '.venv', 'dist', 'build']);
const MAX_FILE_BYTES = 4 * 1024 * 1024;

export function surveyDirectory(dir, limit = 200) {
  const out = [];
  const walk = (current, depth) => {
    if (out.length >= limit || depth > 4) return;
    let entries;
    try { entries = readdirSync(current, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= limit) break;
      if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
      const full = path.join(current, e.name);
      if (e.isDirectory()) { walk(full, depth + 1); continue; }
      let size = 0;
      try { size = statSync(full).size; } catch { continue; }
      if (size > MAX_FILE_BYTES) { out.push({ path: full, size, kind: 'too-large' }); continue; }
      let kind = null;
      try {
        const text = readFileSync(full, 'utf8');
        kind = summary(full, text).kind;
      } catch { /* binary or unreadable */ }
      out.push({ path: full, size, kind });
    }
  };
  walk(dir, 0);
  return out;
}

export function buildContext(dir) {
  const files = surveyDirectory(dir);
  const recognised = files.filter((f) => f.kind);
  const byKind = recognised.reduce((acc, f) => {
    acc[f.kind] = (acc[f.kind] || 0) + 1;
    return acc;
  }, {});

  const details = recognised.slice(0, 12).map((f) => {
    try {
      return { path: path.relative(dir, f.path), ...summary(f.path, readFileSync(f.path, 'utf8')) };
    } catch { return { path: f.path, kind: f.kind }; }
  });

  return { files: files.length, byKind, details, dir };
}

export function composePrompt(task, context) {
  // The task goes first. With it at the end, a long context buries it and weaker models answer the
  // context ("what would you like me to do?") instead of the question. Anchoring the instruction
  // before the material is the difference between a usable answer and a clarifying question.
  const lines = [
    'Task: ' + task,
    '',
    'Answer the task directly. The material below is the workspace; it is context, not a request.',
    '',
    '--- workspace ---',
    `Directory: ${context.dir}`,
    `Files surveyed: ${context.files}`,
    '',
    'Recognised scientific formats:',
  ];
  for (const [kind, n] of Object.entries(context.byKind)) lines.push(`  ${kind}: ${n}`);
  if (context.details.length) {
    lines.push('', 'Summaries:');
    for (const d of context.details) {
      const bits = Object.entries(d).filter(([k]) => !['path', 'kind'].includes(k))
        .map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ');
      lines.push(`  ${d.path} [${d.kind}] ${bits}`);
    }
  }
  return lines.join('\n');
}

export async function runTask({ task, dir, provider = 'echo', providerOptions = {}, context }) {
  const ctx = context || buildContext(dir);
  const instance = create(provider, providerOptions);
  const prompt = composePrompt(task, ctx);
  const { text, events } = await collect(instance.run({ prompt, cwd: dir }));
  return { text, events, prompt, context: ctx, provider: instance.name };
}