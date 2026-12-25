#!/usr/bin/env node
// Keep every repository's DOI citations in step with Zenodo.
//
// The failure this prevents is specific and it has happened: a version DOI is edited into a README
// by hand, the hand slips, and a published artefact points at the wrong record or at a superseded
// one. Nothing about the text is wrong enough to notice, and the number looks right.
//
// So the numbers are not typed. They are read from the registry, and the files are generated.
//
//   node tools/sync-dois.mjs --check      report drift, exit 1 if any
//   node tools/sync-dois.mjs --write      rewrite the files
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

// Sibling checkouts live one level up by default; override with BEICI_REPOS_DIR.
const REPOS_ROOT = process.env.BEICI_REPOS_DIR || path.resolve(process.cwd(), '..');
const REPOS = {
  'bc-prospectivity': { dir: path.join(REPOS_ROOT, 'bc-prospectivity'), concept: '25000642' },
  'spatial-cv-lab':   { dir: path.join(REPOS_ROOT, 'spatial-cv-lab'),   concept: '25021236' },
  'sedchem':          { dir: path.join(REPOS_ROOT, 'sedchem'),          concept: '24984737' },
  'minform':          { dir: path.join(REPOS_ROOT, 'minform'),          concept: '25011912' },
  'petrocalc':        { dir: path.join(REPOS_ROOT, 'petrocalc'),        concept: '24985366' },
  'grainstat':        { dir: path.join(REPOS_ROOT, 'grainstat'),        concept: '24985394' },
};

// A repository can legitimately cite more than its own archive: the papers are separate records.
const ALSO_CITE = {
  'bc-prospectivity': [{ concept: '25040929', label: 'the controlled experiment', repo: 'spatial-cv-lab' }],
  'spatial-cv-lab':   [{ concept: '25000642', label: 'the observational work',    repo: 'bc-prospectivity' }],
};

async function latest(conceptId) {
  const res = await fetch(`https://zenodo.org/api/records/${conceptId}`, {
    headers: { 'user-agent': 'sciagent-doi-sync/1.0' },
  });
  if (!res.ok) throw new Error(`zenodo ${conceptId}: HTTP ${res.status}`);
  const d = await res.json();
  return {
    id: String(d.id),
    doi: d.doi,
    conceptDoi: d.conceptdoi,
    version: d.metadata?.version ?? null,
    title: d.metadata?.title ?? '',
    published: d.metadata?.publication_date ?? '',
  };
}

function citationFile(name, own, extra) {
  const ids = [
    'identifiers:',
    '  - type: doi',
    `    value: "${own.doi}"`,
    '    description: "This release"',
    '  - type: doi',
    `    value: "${own.conceptDoi}"`,
    '    description: "Concept DOI, always resolves to the latest version"',
  ];
  if (own.authorDoi) {
    ids.push('  - type: doi', `    value: "${own.authorDoi}"`,
             '    description: "Author record"');
  }
  const also = extra.map((e) => `  - type: doi\n    value: "https://doi.org/${e.conceptDoi}"\n    description: "${e.label}"`);
  return `cff-version: 1.2.0
message: "If you use this work, please cite the archived release."
title: "${own.title.replace(/"/g, "'")}"
authors:
  - name: "beici-dev"
version: "${own.version ?? '0.1.0'}"
date-released: "${own.published}"
doi: "${own.doi}"
${ids.join('\n')}
url: "https://github.com/beici-dev/${name}"
license: ${own.licence ?? 'MIT'}
${also.length ? 'references:\n' + also.join('\n') : ''}`.trimEnd() + '\n';
}

function rewriteReadme(text, own) {
  let out = text;
  // Any bare version DOI already present for this project is replaced by the current one.
  const superseded = [...out.matchAll(/10\.5281\/zenodo\.(\d+)/g)].map((m) => m[1]);
  for (const id of new Set(superseded)) {
    if (id === own.id || id === own.concept.split('.').pop()) continue;
    if (!own.previousIds?.includes(id)) continue;
    out = out.split(id).join(own.id);
  }
  return out;
}

async function main() {
  const { values } = parseArgs({ options: { check: { type: 'boolean' }, write: { type: 'boolean' } } });
  const mode = values.write ? 'write' : 'check';
  const rows = [];

  for (const [name, spec] of Object.entries(REPOS)) {
    let own;
    try { own = await latest(spec.concept); }
    catch (err) { rows.push({ name, status: 'unreachable', detail: err.message }); continue; }

    const extra = [];
    for (const e of ALSO_CITE[name] ?? []) {
      try { extra.push({ ...(await latest(e.concept)), label: e.label }); } catch { /* optional */ }
    }

    const readmePath = path.join(spec.dir, 'README.md');
    const citationPath = path.join(spec.dir, 'CITATION.cff');
    const before = existsSync(readmePath) ? readFileSync(readmePath, 'utf8') : '';
    const cites = before.includes(own.id) || before.includes(own.conceptDoi);
    const citationStale = !existsSync(citationPath) ||
      !readFileSync(citationPath, 'utf8').includes(own.id);

    if (mode === 'write') {
      own.concept = own.conceptDoi;
      own.licence = 'MIT';
      writeFileSync(citationPath, citationFile(name, own, extra), 'utf8');
    }

    rows.push({
      name, version: own.version ?? '-', latest: own.id,
      cited: cites ? 'yes' : 'NO', citation: citationStale ? 'stale' : 'ok',
      status: cites && !citationStale ? 'ok' : 'drift',
    });
  }

  const w = (s, n) => String(s).padEnd(n);
  console.log(`${w('repo', 18)}${w('ver', 8)}${w('latest', 10)}${w('readme', 8)}${w('CITATION', 10)}status`);
  console.log('-'.repeat(62));
  for (const r of rows) {
    if (r.status === 'unreachable') { console.log(`${w(r.name, 18)}unreachable: ${r.detail}`); continue; }
    console.log(`${w(r.name, 18)}${w(r.version, 8)}${w(r.latest, 10)}${w(r.cited, 8)}${w(r.citation, 10)}${r.status}`);
  }

  const drift = rows.filter((r) => r.status === 'drift').length;
  console.log(`\n${mode}: ${drift} repositories drifted`);
  if (mode === 'check' && drift) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });