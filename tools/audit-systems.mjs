#!/usr/bin/env node
// Audit automated-research systems for whether their domain generality is implemented or declared.
//
// The question this answers: a system that ships N domain profiles and one prompt bank has N
// domains on paper and one in practice. For spatially autocorrelated data that is not cosmetic —
// the machine-learning prompt asks for a random train/test split, and a random split on
// autocorrelated data reports skill the model does not have.
//
// Usage
//   node tools/audit-systems.mjs --repo owner/name
//   node tools/audit-systems.mjs --list repos.txt
//   node tools/audit-systems.mjs --search "autonomous research agent" --min-stars 100
//
// Requires GITHUB_TOKEN in the environment for anything beyond a handful of repositories; the
// unauthenticated limit is 60 requests an hour and this uses two to five per repository.

import { readFileSync, writeFileSync } from 'node:fs';

const API = 'https://api.github.com';
const TOKEN = process.env.GITHUB_TOKEN ?? '';

// Directory names that indicate a domain abstraction.
const DOMAIN_DIRS = ['domains', 'domain', 'profiles', 'domain_profiles'];
// Directory names that hold prompt banks.
const PROMPT_DIRS = ['prompts', 'prompt', 'banks', 'prompt_banks'];

// A declared set of domain identifiers, however it is spelled.
const DOMAIN_CONST = /^[A-Z_]*(?:SUPPORTED_|KNOWN_|VALID_|_)?DOMAINS?\s*[:=]\s*[(\[]([^\n]{0,400})/m;
// The pattern that makes generality hollow: an explicit catch-all.
// A fallback only counts if it is about domain routing. An earlier version matched any "fallback"
// in the tree and fired on a matplotlib style fallback: "seaborn-v0_8-whitegrid if SciencePlots is
// not installed". That is not a domain decision, and counting it would have made the survey wrong.
const FALLBACK = /(?:fall\s*back|falls\s*back|fallback)[^.\n]{0,80}?\b(?:bank|prompt|domain|ml\b|default\s+bank)|(?:bank|prompt|domain)[^.\n]{0,60}?(?:fall\s*back|falls\s*back|fallback)/i;
// Files that cannot carry a domain-routing decision, however often they say "fallback".
const NOT_ROUTING = /(?:style|theme|css|colour|color|font|plot|figure|render|log|retry|network|http|timeout)/i;

async function gh(path, raw = false) {
  const url = path.startsWith('http') ? path : `${API}${path}`;
  const headers = { 'User-Agent': 'sciagent-audit', Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json' };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(45000) });
  if (!res.ok) {
    const err = new Error(`${res.status} ${res.statusText} ${url}`);
    err.status = res.status;
    throw err;
  }
  return raw ? res.text() : res.json();
}

function classify({ profiles, banks, skills, declared }) {
  // Two architectures express domain knowledge, and a detector that knows only one of them will
  // report the other as absent. The routing form swaps a prompt bank per domain; the loading form
  // hands the harness a pack of SKILL.md files and lets it decide which to read. Both are real.
  //
  // The measurement that matters is therefore: how many domains are declared, against how many
  // places the system can actually behave differently — banks for the routing form, skills for the
  // loading form.
  // The routing form admits a direct measurement: how many declared domains have no behaviour of
  // their own. A system with 29 profiles and 3 banks has 26 domains that resolve to a bank chosen for
  // some other domain. That number is reported separately as `orphans`; the label below summarises
  // the architecture, not the gap.
  const orphans = Math.max(0, profiles - banks);

  if (profiles === 0 && banks === 0 && skills === 0 && declared.length === 0) return 'NONE';

  // A system with prompt modules but no domain layer is organised by ROLE, not by domain. Counting
  // its role files as "banks" and calling it IMPLEMENTED conflates the two: paper-orchestra's seven
  // modules are lit_review, outline, format, section_writing and so on — each an agent, none a
  // domain. That mistake made five systems look like they implement domain generality when they do
  // not have a domain concept at all.
  if (profiles === 0 && banks >= 2) return 'ROLE_MODULES';

  // Checked before the skills branch: a system can ship a skills pack and still route 26 of its 29
  // declared domains to a bank written for something else.
  if (profiles >= 5 && orphans >= 5) return 'DECLARED_ONLY';
  if (skills >= 20) return 'SKILLS';
  if (banks >= 3 && profiles > 0) return 'IMPLEMENTED';
  if (banks >= 2) return 'PARTIAL';
  if (profiles > 0 || banks > 0 || skills > 0) return 'THIN';
  return 'NONE';
}

export async function auditRepo(fullName) {
  const out = {
    repo: fullName, ok: false, error: null,
    stars: 0, language: null, licence: null, pushed: null,
    domainDirs: [], promptDirs: [], profiles: 0, banks: 0, skills: 0, orphans: 0,
    declared: [], fallback: false, fallbackFile: null,
    classification: null, evidence: [],
  };

  try {
    const meta = await gh(`/repos/${fullName}`);
    out.stars = meta.stargazers_count;
    out.language = meta.language;
    out.licence = meta.license?.spdx_id ?? null;
    out.pushed = meta.pushed_at?.slice(0, 10) ?? null;
    const branch = meta.default_branch;

    const tree = await gh(`/repos/${fullName}/git/trees/${branch}?recursive=1`);
    const blobs = tree.tree.filter((t) => t.type === 'blob');
    const dirs = new Set();
    for (const b of blobs) {
      const parts = b.path.split('/');
      if (parts.length > 1) dirs.add(parts.slice(0, -1).join('/'));
    }

    // Where the domain abstraction lives.
    const domainDirs = [...dirs].filter((d) => {
      const leaf = d.split('/').pop().toLowerCase();
      return DOMAIN_DIRS.includes(leaf);
    });
    const promptDirs = [...dirs].filter((d) => {
      const leaf = d.split('/').pop().toLowerCase();
      return PROMPT_DIRS.includes(leaf);
    });
    out.domainDirs = domainDirs.slice(0, 6);
    out.promptDirs = promptDirs.slice(0, 6);

    // Count profile files: the number of domains a system claims to support.
    const profileFiles = blobs.filter((b) => {
      if (!/\.(ya?ml|json|toml)$/i.test(b.path)) return false;
      const inDomainDir = domainDirs.some((d) => b.path.startsWith(`${d}/`));
      if (inDomainDir) return true;
      return /(?:^|\/)(?:profiles?|domains?)\/[^/]+\.(ya?ml|json|toml)$/i.test(b.path);
    });
    out.profiles = profileFiles.length;

    // Count prompt banks: the number of places behaviour can actually differ.
    const promptFiles = blobs.filter((b) => {
      if (!/\.(py|mjs|cjs|js|ts|ya?ml|json)$/i.test(b.path)) return false;
      return promptDirs.some((d) => b.path.startsWith(`${d}/`));
    });
    // A bank is a module that carries a stage table, not every helper that happens to sit there.
    const bankCandidates = promptFiles.filter((b) => !/(^|\/)(?:__init__|index|manager|registry|shared|utils?|base|helpers?)\.[a-z]+$/i.test(b.path));
    out.banks = bankCandidates.length;

    // The loading architecture: a pack of SKILL.md files the harness chooses from.
    out.skills = blobs.filter((b) => /(?:^|\/)SKILL\.md$/i.test(b.path)
      || /\.skill\.md$/i.test(b.path)).length;

    // Read the most likely source of the domain constant and of the fallback.
    const candidates = blobs
      .filter((b) => /\.(py|mjs|cjs|js|ts)$/i.test(b.path))
      .filter((b) => /(domain|prompt|manager|config|router|dispatch|bank)/i.test(b.path))
      .filter((b) => !NOT_ROUTING.test(b.path))
      .filter((b) => b.size < 200_000)
      .slice(0, 12);

    for (const f of candidates) {
      let text;
      try { text = await gh(`/repos/${fullName}/contents/${f.path}`, true); } catch { continue; }

      const constMatch = text.match(DOMAIN_CONST);
      if (constMatch && out.declared.length === 0) {
        out.declared = [...constMatch[1].matchAll(/["']([a-z0-9_\-]{2,40})["']/gi)].map((m) => m[1]);
      }
      if (!out.fallback) {
        const m = text.match(FALLBACK);
        if (m) {
          out.fallback = true;
          out.fallbackFile = f.path;
          const at = m.index ?? 0;
          out.evidence.push(`${f.path}: ${text.slice(Math.max(0, at - 60), at + 140).replace(/\s+/g, ' ')}`);
        }
      }
      if (out.declared.length && out.fallback) break;
    }

    out.orphans = Math.max(0, out.profiles - out.banks);
    out.classification = classify(out);
    out.ok = true;
  } catch (err) {
    out.error = err.message;
  }
  return out;
}

async function search(query, minStars) {
  const q = encodeURIComponent(`${query} stars:>${minStars}`);
  const res = await gh(`/search/repositories?q=${q}&sort=stars&order=desc&per_page=30`);
  return res.items.map((i) => i.full_name);
}

function pad(s, n) {
  const str = String(s ?? '');
  return str.length >= n ? str.slice(0, n - 1) + '…' : str + ' '.repeat(n - str.length);
}

function render(rows) {
  // Orphans is the number this survey is about: declared domains with no behaviour of their own.
  const head = pad('repository', 40) + pad('stars', 8) + pad('prof', 6) + pad('bank', 6) +
    pad('orphan', 8) + pad('skill', 7) + pad('fall', 6) + 'class';
  const lines = [head, '-'.repeat(head.length)];
  for (const r of rows) {
    if (!r.ok) { lines.push(pad(r.repo, 40) + '  error: ' + r.error); continue; }
    lines.push(
      pad(r.repo, 40) + pad(r.stars, 8) + pad(r.profiles, 6) + pad(r.banks, 6) +
      pad(r.orphans, 8) + pad(r.skills, 7) + pad(r.fallback ? 'yes' : '-', 6) + r.classification,
    );
  }
  return lines.join(String.fromCharCode(10));
}

async function main() {
  const argv = process.argv.slice(2);
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--repo') args.repo = argv[++i];
    else if (a === '--list') args.list = argv[++i];
    else if (a === '--search') args.search = argv[++i];
    else if (a === '--min-stars') args.minStars = Number(argv[++i]);
    else if (a === '--json') args.json = true;
    else if (a === '--out') args.out = argv[++i];
    else args._.push(a);
  }

  let targets = [];
  if (args.repo) targets = [args.repo];
  else if (args.list) targets = readFileSync(args.list, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  else if (args.search) targets = await search(args.search, args.minStars ?? 50);
  else {
    process.stdout.write(`audit-systems: a survey of domain generality in automated-research systems

  --repo owner/name      audit one repository
  --list file            audit every repository listed, one per line
  --search "query"       find candidates by GitHub search
  --min-stars n          star floor for --search (default 50)
  --json                 emit JSON instead of a table
  --out file             also write the report to a file

Classification:
  IMPLEMENTED          a domain layer whose banks match its profiles
  ROLE_MODULES         prompt modules organised by agent role, with no domain concept
  PARTIAL              several banks, but profiles outnumber them
  DECLARED_ONLY        many profiles, at most one bank: N domains on paper, one in practice
  THIN                 a domain hook with little behind it
  SKILLS               domain knowledge lives in a SKILL.md pack, not in routed banks
  NONE                 no domain layer at all
`);
    return 0;
  }

  const rows = [];
  for (const t of targets) {
    process.stderr.write(`  auditing ${t} …\n`);
    rows.push(await auditRepo(t));
  }

  rows.sort((a, b) => (b.stars ?? 0) - (a.stars ?? 0));
  const text = args.json ? JSON.stringify(rows, null, 2) : render(rows);
  process.stdout.write(`${text}\n`);
  if (args.out) writeFileSync(args.out, text);

  if (!args.json) {
    const counts = rows.reduce((acc, r) => { const k = r.classification ?? 'ERROR'; acc[k] = (acc[k] ?? 0) + 1; return acc; }, {});
    process.stderr.write(`\n${rows.length} repositories\n`);
    for (const [k, v] of Object.entries(counts)) process.stderr.write(`  ${k}: ${v}\n`);
  }
  return 0;
}

// Entry-point detection that survives Windows paths and being imported by a test.
import { pathToFileURL } from 'node:url';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main());
}
