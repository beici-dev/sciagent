#!/usr/bin/env node
// sciagent audit — check a manuscript before a reviewer does.
//
//   node cli.mjs audit <manuscript> [--results <dir>] [--json]
//
// Exit code is 1 when the verdict is REJECT, so this drops into a pre-submission hook or CI step.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { auditAll } from './audit/index.mjs';

const TEXT_EXT = new Set(['.tex', '.md', '.txt', '.csv', '.json', '.yaml', '.yml']);

function readTextFiles(dir) {
  const out = {};
  let entries;
  try { entries = readdirSync(dir); } catch { return out; }
  for (const name of entries) {
    const full = join(dir, name);
    let st;
    try { st = statSync(full); } catch { continue; }
    if (st.isDirectory()) {
      Object.assign(out, readTextFiles(full));
    } else if (TEXT_EXT.has(extname(name).toLowerCase())) {
      try { out[basename(full)] = readFileSync(full, 'utf8'); } catch { /* unreadable, skip */ }
    }
  }
  return out;
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--results') { args.results = argv[++i]; }
    else if (a === '--tolerance') { args.tolerance = Number(argv[++i]); }
    else if (a === '--allow') { args.allow = (args.allow ?? []).concat(argv[++i].split(',')); }
    else if (a.startsWith('--')) { args[a.slice(2)] = true; }
    else args._.push(a);
  }
  return args;
}

const USAGE = `sciagent audit <manuscript> [options]

  --results <dir>   directory of result files to trace numbers against
  --json            emit the report as JSON
  --tolerance <n>   relative tolerance for number matching (default 0.005)\n  --allow <list>    comma-separated numbers that describe external datasets, e.g. 74,408,266,599

Exit code 1 when the verdict is REJECT.

Checks:
  spatial claims    is a score reported with the split that produced it, and the block size
  numbers           does every decimal trace to a stored value at the precision written
`;

function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0];

  if (!command || command === 'help' || args.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (command !== 'audit') {
    process.stderr.write(`unknown command: ${command}\n\n${USAGE}`);
    return 2;
  }

  const manuscriptPath = args._[1];
  if (!manuscriptPath) {
    process.stderr.write(`audit needs a manuscript path\n\n${USAGE}`);
    return 2;
  }

  let manuscript;
  try { manuscript = readFileSync(manuscriptPath, 'utf8'); }
  catch (err) { process.stderr.write(`cannot read ${manuscriptPath}: ${err.message}\n`); return 2; }

  const results = args.results ? readTextFiles(args.results) : {};
  const report = auditAll({ manuscript, results, tolerance: args.tolerance, allow: args.allow ?? [] });

  if (args.json) {
    process.stdout.write(`${JSON.stringify(report.toJSON(), null, 2)}\n`);
  } else {
    process.stdout.write(`${report.summary()}\n`);
  }
  return report.rejected ? 1 : 0;
}

process.exit(main());