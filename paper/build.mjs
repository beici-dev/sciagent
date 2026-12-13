// Build a paper: bind the slots, audit the result, emit nothing if the audit rejects.
//
// The order is deliberate. Binding happens first, so a manuscript that references a number the
// results do not contain never reaches the audit. The audit runs on the bound text, so what is
// checked is exactly what would be published, not the template it came from.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseSpec } from './spec.mjs';
import { bind, toMarkdown } from './bind.mjs';
import { auditAll } from '../audit/index.mjs';

/**
 * @param {{specPath: string, manifestPath?: string, resultsDir?: string, allow?: string[], tolerance?: number}} opts
 */
export function buildPaper(opts) {
  const specText = readFileSync(opts.specPath, 'utf8');
  const spec = parseSpec(specText);

  const manifest = opts.manifestPath
    ? JSON.parse(readFileSync(opts.manifestPath, 'utf8'))
    : {};

  const bound = bind(spec, manifest);
  const report = { bound, audit: null, markdown: null, emitted: false };

  // A slot that does not resolve ends the build. This is the point of the tool.
  if (!bound.ok) {
    report.audit = { severity: 'REJECT', rejected: true, issues: [], summary: () => bound.summary() };
    return report;
  }

  const markdown = toMarkdown(bound);

  // Read the result files, if any, so numbers can be traced to stored values.
  const results = opts.resultsDir ? readTextFiles(opts.resultsDir) : {};
  const audit = auditAll({ manuscript: markdown, results, allow: opts.allow ?? [], tolerance: opts.tolerance });

  report.audit = audit;
  report.draft = markdown;
  // A rejected manuscript is kept as a draft for inspection but never offered as markdown, so
  // no caller can write it out by accident.
  report.markdown = audit.rejected ? null : markdown;
  report.emitted = !audit.rejected;
  return report;
}

import { readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const TEXT_EXT = new Set(['.tex', '.md', '.txt', '.csv', '.json', '.yaml', '.yml']);

export function readTextFiles(dir) {
  const out = {};
  const walk = (d) => {
    let entries;
    try { entries = readdirSync(d); } catch { return; }
    for (const name of entries) {
      const full = join(d, name);
      let st;
      try { st = statSync(full); } catch { continue; }
      if (st.isDirectory()) walk(full);
      else if (TEXT_EXT.has(extname(name).toLowerCase())) {
        try { out[name] = readFileSync(full, 'utf8'); } catch { /* unreadable, skip */ }
      }
    }
  };
  walk(dir);
  return out;
}

export function writePaper(report, outPath) {
  if (!report.emitted || !report.markdown) return false;
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, report.markdown, 'utf8');
  return true;
}
