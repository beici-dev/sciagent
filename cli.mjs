#!/usr/bin/env node
// sciagent — audit a manuscript, or build one from bound results.
//
//   node cli.mjs audit <manuscript> [--results <dir>] [--json]
//   node cli.mjs paper <spec.md>    [--manifest <file>] [--results <dir>] [--out <file>]
//
// Exit code is 1 when the verdict is REJECT, so this drops into a pre-submission hook or CI step.

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { auditAll } from './audit/index.mjs';
import { buildPaper, writePaper, readTextFiles } from './paper/build.mjs';

const USAGE = `sciagent <command> [options]

  audit <manuscript>   check the reporting of a score and the provenance of every number
  paper <spec.md>      build a manuscript whose numbers are bound to results

audit options
  --results <dir>      directory of result files to trace numbers against
  --allow <list>       comma-separated numbers that describe external datasets
  --tolerance <n>      relative tolerance for number matching (default 0.005)
  --json               emit the report as JSON

paper options
  --manifest <file>    JSON of values the spec's {{slots}} resolve against
  --results <dir>      result files, for number tracing
  --out <file>         write the bound manuscript here, only if the audit passes
  --allow <list>       as above
  --json               emit the report as JSON

A slot that does not resolve ends the build. A manuscript whose audit rejects is not written.
Exit code 1 on REJECT.
`;

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--results') args.results = argv[++i];
    else if (a === '--manifest') args.manifest = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--tolerance') args.tolerance = Number(argv[++i]);
    else if (a === '--allow') args.allow = (args.allow ?? []).concat(argv[++i].split(','));
    else if (a.startsWith('--')) args[a.slice(2)] = true;
    else args._.push(a);
  }
  return args;
}

function readAllText(dir) {
  const out = {};
  const walk = (d) => {
    let entries;
    try { entries = readdirSync(d); } catch { return; }
    for (const name of entries) {
      const full = join(d, name);
      let st;
      try { st = statSync(full); } catch { continue; }
      if (st.isDirectory()) walk(full);
      else if (['.tex', '.md', '.txt', '.csv', '.json', '.yaml', '.yml'].includes(extname(name).toLowerCase())) {
        try { out[basename(full)] = readFileSync(full, 'utf8'); } catch { /* skip */ }
      }
    }
  };
  walk(dir);
  return out;
}

function cmdAudit(args) {
  const path = args._[1];
  if (!path) {
    process.stderr.write('audit needs a manuscript path\n\n' + USAGE);
    return 2;
  }
  let manuscript;
  try { manuscript = readFileSync(path, 'utf8'); }
  catch (err) { process.stderr.write('cannot read ' + path + ': ' + err.message + '\n'); return 2; }

  const results = args.results ? readAllText(args.results) : {};
  const report = auditAll({ manuscript, results, tolerance: args.tolerance, allow: args.allow ?? [] });

  process.stdout.write(args.json ? JSON.stringify(report.toJSON(), null, 2) + '\n' : report.summary() + '\n');
  return report.rejected ? 1 : 0;
}

function cmdPaper(args) {
  const path = args._[1];
  if (!path) {
    process.stderr.write('paper needs a spec path\n\n' + USAGE);
    return 2;
  }
  let report;
  try {
    report = buildPaper({
      specPath: path,
      manifestPath: args.manifest,
      resultsDir: args.results,
      allow: args.allow ?? [],
      tolerance: args.tolerance,
    });
  } catch (err) {
    process.stderr.write('cannot build ' + path + ': ' + err.message + '\n');
    return 2;
  }

  if (args.json) {
    process.stdout.write(JSON.stringify({
      bound: report.bound.summary(),
      slots: report.bound.bound.length,
      missing: report.bound.missing,
      severity: report.audit.severity,
      emitted: report.emitted,
      issues: report.audit.issues ?? [],
    }, null, 2) + '\n');
  } else {
    process.stdout.write(report.bound.summary() + '\n\n' + report.audit.summary() + '\n');
    process.stdout.write(report.emitted ? '\nmanuscript emitted\n' : '\nmanuscript NOT emitted\n');
  }

  if (report.emitted && args.out && writePaper(report, args.out)) {
    process.stdout.write('written to ' + args.out + '\n');
    // A sidecar so the renderer carries the verdict rather than being told it. A stamp typed in by
    // hand is a claim about an audit; a stamp read from the audit's own output is the audit.
    const sidecar = args.out.replace(/\.[^.]+$/, '') + '.audit.json';
    const numbers = report.audit.reports?.find((r) => r.kind === 'numbers');
    writeFileSync(sidecar, JSON.stringify({
      verdict: report.audit.severity,
      rejected: report.audit.rejected,
      slots: report.bound.bound.length,
      sections: report.bound.sections.length,
      numbers: numbers ? { checked: numbers.checked, traced: numbers.traced, unexplained: numbers.unexplained?.length ?? 0 } : null,
      issues: (report.audit.issues ?? []).map((i) => ({ rule: i.rule, severity: i.severity, line: i.line })),
      source: args._[1],
      built: new Date().toISOString(),
    }, null, 2) + '\n');
    process.stdout.write('audit written to ' + sidecar + '\n');
  }
  return report.emitted ? 0 : 1;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0];

  if (!command || command === 'help' || args.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (command === 'audit') return cmdAudit(args);
  if (command === 'paper') return cmdPaper(args);

  process.stderr.write('unknown command: ' + command + '\n\n' + USAGE);
  return 2;
}

process.exit(main());