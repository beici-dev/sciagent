// Tests for the paper builder.
//
// The builder's job is to fail. A manuscript whose numbers are slots either resolves every slot
// against a result file or does not get written, and a manuscript whose audit rejects does not get
// written either. These tests hold it to both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parseSpec, slotsOf, format } from '../paper/spec.mjs';
import { bind, flatten, toMarkdown } from '../paper/bind.mjs';
import { buildPaper } from '../paper/build.mjs';

const MANIFEST = {
  auc: { random: 0.931, blocked: 0.881 },
  gap: { point: 0.0413, lo: 0.0347, hi: 0.0484 },
  n: 65008,
};

function tmp(files) {
  const dir = mkdtempSync(join(tmpdir(), 'sciagent-'));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body, 'utf8');
  return dir;
}

test('front matter is parsed into meta', () => {
  const spec = parseSpec('---\ntitle: A paper\nauthors: [a, b]\n---\n\nBody text.\n');
  assert.equal(spec.meta.title, 'A paper');
  assert.deepEqual(spec.meta.authors, ['a', 'b']);
  assert.equal(spec.sections[0].text.trim(), 'Body text.');
});

test('sections split on level-two headings', () => {
  const spec = parseSpec('---\ntitle: t\n---\n\nIntro.\n\n## Method\n\nText.\n');
  assert.equal(spec.sections.length, 2);
  assert.equal(spec.sections[1].heading, 'Method');
});

test('slots are found with their section and format', () => {
  const spec = parseSpec('## R\n\nGap {{gap.point:.4f}} and n {{n}}.\n');
  const slots = slotsOf(spec);
  assert.equal(slots.length, 2);
  assert.equal(slots[0].key, 'gap.point');
  assert.equal(slots[0].format, '.4f');
  assert.equal(slots[0].section, 'R');
});

test('formatting honours the decimal count', () => {
  assert.equal(format(0.9312, '.3f'), '0.931');
  assert.equal(format(0.0413, '.4f'), '0.0413');
  assert.equal(format(65008, null), '65008');
});

test('scientific notation does not collapse to zero', () => {
  // A p-value stored as 1.03e-10 must not print as 0.0; that is a different claim.
  assert.equal(format(1.0377e-10, '.1e'), '1.0e-10');
  assert.equal(format(6.226e-6, '.2e'), '6.23e-6');
  assert.equal(format(0.00139, '.5f'), '0.00139');
});

test('percent format scales a stored proportion', () => {
  // 0.6271 printed with .1f gives 0.6, which is off by a hundred and reads as a different claim.
  assert.equal(format(0.6271, '.1%'), '62.7');
  assert.equal(format(0.6271, '.2%'), '62.71');
  assert.equal(format(0.6271, '%'), '63');
});

test('nested manifests flatten to dotted keys', () => {
  const flat = flatten(MANIFEST);
  assert.equal(flat['auc.random'], 0.931);
  assert.equal(flat['gap.hi'], 0.0484);
  assert.equal(flat.n, 65008);
});

test('every slot binds when the manifest has it', () => {
  const spec = parseSpec('---\ntitle: t\n---\n\nA {{auc.random:.3f}} and {{n}}.\n');
  const b = bind(spec, MANIFEST);
  assert.equal(b.ok, true);
  assert.equal(b.bound.length, 2);
  assert.match(b.sections[0].text, /0\.931/);
});

test('an unbound slot stops the build and names its location', () => {
  const spec = parseSpec('---\ntitle: t\n---\n\n## R\n\nSix {{n}}, then {{does.not.exist}}.\n');
  const b = bind(spec, MANIFEST);
  assert.equal(b.ok, false);
  assert.equal(b.missing.length, 1);
  assert.equal(b.missing[0].key, 'does.not.exist');
  assert.equal(b.missing[0].section, 'R');
  assert.match(b.summary(), /did not resolve/);
});

test('an unbound slot is left visible rather than blanked', () => {
  const spec = parseSpec('---\ntitle: t\n---\n\nA {{missing.key}} here.\n');
  const b = bind(spec, MANIFEST);
  assert.match(b.sections[0].text, /\{\{missing\.key\}\}/);
});

test('a slot the pattern cannot match still fails the build', () => {
  // Keys with a space never matched the pattern, so the binder never saw them and the manuscript
  // emitted with literal braces while reporting every slot bound.
  const spec = parseSpec('---\ntitle: t\n---\n\nA {{families.Porphyry Cu.auc}} here.\n');
  const b = bind(spec, { 'families.Porphyry Cu.auc': 0.876 });
  assert.equal(b.ok, false);
  assert.match(b.summary(), /left in the output|did not resolve/);
});

test('a null value counts as unbound', () => {
  const spec = parseSpec('---\ntitle: t\n---\n\nA {{v}} here.\n');
  const b = bind(spec, { v: null });
  assert.equal(b.ok, false);
  assert.match(b.missing[0].reason ?? '', /null|NaN/);
});

test('markdown round-trips the bound text', () => {
  const spec = parseSpec('---\ntitle: T\nauthors: someone\n---\n\n## A\n\nText {{n}}.\n');
  const md = toMarkdown(bind(spec, MANIFEST));
  assert.match(md, /^# T/m);
  assert.match(md, /## A/);
  assert.match(md, /Text 65008\./);
});

test('a complete manuscript is emitted', () => {
  const dir = tmp({
    'paper.md': '---\ntitle: t\n---\n\n## R\n\nA random 5-fold split gives AUC {{auc.random:.3f}} ' +
                'and grouped folds on 1 deg blocks give {{auc.blocked:.3f}}. The residual range is 118.5 km.\n',
    'm.json': JSON.stringify(MANIFEST),
  });
  const r = buildPaper({ specPath: join(dir, 'paper.md'), manifestPath: join(dir, 'm.json') });
  assert.equal(r.bound.ok, true);
  assert.equal(r.emitted, true);
  assert.equal(r.audit.severity, 'PASS');
});

test('a manuscript with an unresolved slot is not emitted', () => {
  const dir = tmp({
    'paper.md': '---\ntitle: t\n---\n\n## R\n\nA {{auc.random:.3f}} and now {{not.there}}.\n',
    'm.json': JSON.stringify(MANIFEST),
  });
  const r = buildPaper({ specPath: join(dir, 'paper.md'), manifestPath: join(dir, 'm.json') });
  assert.equal(r.bound.ok, false);
  assert.equal(r.emitted, false);
  assert.equal(r.markdown, null);
});

test('a build writes a sidecar the renderer can read', () => {
  // The stamp on the document must come from the audit's own output, not from whoever ran the
  // renderer. A stamp typed in is a claim about an audit; a stamp read from the sidecar is the audit.
  const dir = tmp({
    'paper.md': '---\ntitle: t\n---\n\n## R\n\nA random 5-fold split gives AUC {{auc.random:.3f}} ' +
                'and grouped folds on 1 deg blocks give {{auc.blocked:.3f}}. The residual range is 118.5 km.\n',
    'm.json': JSON.stringify(MANIFEST),
  });
  const r = buildPaper({ specPath: join(dir, 'paper.md'), manifestPath: join(dir, 'm.json') });
  assert.equal(r.emitted, true);
  const json = JSON.parse(JSON.stringify(r.audit.toJSON()));
  assert.equal(json.severity, 'PASS');
  assert.ok(json.reports.find((x) => x.kind === 'numbers'));
});

test('a rejected build exposes no markdown for a renderer to pick up', () => {
  const dir = tmp({
    'paper.md': '---\ntitle: t\n---\n\n## R\n\nAn AUC of {{auc.random:.3f}} with no scheme.\n',
    'm.json': JSON.stringify(MANIFEST),
  });
  const r = buildPaper({ specPath: join(dir, 'paper.md'), manifestPath: join(dir, 'm.json') });
  assert.equal(r.emitted, false);
  assert.equal(r.markdown, null);
  assert.ok(r.draft, 'the draft is still available for inspection');
});

test('a manuscript whose claim audit rejects is not emitted', () => {
  // Every slot resolves; the problem is that a bare AUC with no stated split is unsupportable.
  const dir = tmp({
    'paper.md': '---\ntitle: t\n---\n\n## R\n\nThe model reaches {{auc.random:.3f}} AUC and works.\n',
    'm.json': JSON.stringify(MANIFEST),
  });
  const r = buildPaper({ specPath: join(dir, 'paper.md'), manifestPath: join(dir, 'm.json') });
  assert.equal(r.bound.ok, true);
  assert.equal(r.audit.severity, 'REJECT');
  assert.equal(r.emitted, false);
  assert.equal(r.markdown, null);
});

test('numbers in a built manuscript trace back to the supplied results', () => {
  const dir = tmp({
    'paper.md': '---\ntitle: t\n---\n\n## R\n\nA random 5-fold split gives AUC {{auc.random:.3f}} ' +
                'and grouped folds on 1 deg blocks give {{auc.blocked:.3f}}. The residual range is 118.5 km.\n',
    'm.json': JSON.stringify(MANIFEST),
    'out.csv': 'auc_random\n0.931\n',
  });
  const r = buildPaper({
    specPath: join(dir, 'paper.md'),
    manifestPath: join(dir, 'm.json'),
    resultsDir: dir,
  });
  assert.equal(r.emitted, true);
  const numbers = r.audit.reports.find((x) => x.kind === 'numbers');
  assert.ok(numbers.checked > 0);
});