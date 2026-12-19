// Tests for the audit layer.
//
// The claim audit is not a parser and not a linter. It checks whether a reader can tell which of
// three numbers a paper is reporting: on a public British Columbia survey the same data gives AUC
// 0.931 under a random split, 0.881 under grouped folds on 1-degree blocks, and 0.856 when every
// training sample within 25 km of a known deposit is withheld. A paper that prints the first without
// the second is not wrong about the arithmetic, it is wrong about the claim.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { auditSpatialClaims } from '../audit/spatial.mjs';
import { auditNumbers, collectKnown } from '../audit/numbers.mjs';
import { auditAll } from '../audit/index.mjs';

const FULL = `
We report three holdouts. A random 5-fold split gives an AUC of 0.931, grouped folds on
1 deg blocks give an AUC of 0.881, and withholding every training sample within 25 km of a
known deposit gives an AUC of 0.856. The model's residual has an effective range of 118.5 km,
which is why the block size changes the answer. Buffer precision is 31.2% [26.2, 43.2].
`;

// --- claim audit -----------------------------------------------------------

test('a fully reported result passes', () => {
  const r = auditSpatialClaims(FULL);
  assert.equal(r.severity, 'PASS');
  assert.deepEqual(r.issues, []);
});

test('an AUC with no stated scheme is rejected', () => {
  const r = auditSpatialClaims('We obtain an AUC of 0.931, so the model works well.');
  assert.ok(r.rules.includes('auc_without_stated_split'));
  assert.equal(r.rejected, true);
});

test('a value written before the metric name is caught too', () => {
  const r = auditSpatialClaims('Our model reaches 0.931 AUC on held-out data.');
  assert.ok(r.rules.includes('auc_without_stated_split'));
});

test('a random split with no blocked companion is rejected', () => {
  const r = auditSpatialClaims('Under a random 5-fold split we obtain an AUC of 0.931.');
  assert.ok(r.rules.includes('unpaired_random_score'));
  assert.equal(r.rejected, true);
});

test('a blocked split with no block size is rejected', () => {
  const r = auditSpatialClaims('We use spatial block cross-validation and obtain an AUC of 0.881.');
  assert.ok(r.rules.includes('block_size_unstated'));
  assert.equal(r.rejected, true);
});

test('block size in either unit satisfies the rule', () => {
  for (const size of ['1 deg', '1 degree', '100 km', '25 km']) {
    const text = `Spatial block cross-validation with a ${size} block gives an AUC of 0.881. ` +
                 'The residual range is 118.5 km.';
    assert.ok(!auditSpatialClaims(text).rules.includes('block_size_unstated'), size);
  }
});

test('every common phrasing of a random split is detected', () => {
  for (const phrasing of ['random split', 'randomly split', 'k-fold', '5-fold', 'ten-fold', 'shuffled folds']) {
    const text = `Using a ${phrasing} we obtain an AUC of 0.931.`;
    assert.ok(auditSpatialClaims(text).rules.includes('unpaired_random_score'), phrasing);
  }
});

test('a gap with no explanation warns but does not reject', () => {
  const text = 'A random 5-fold split gives 0.931 and grouped folds on 1 deg blocks give 0.881.';
  const r = auditSpatialClaims(text);
  assert.ok(r.rules.includes('residual_range_missing'));
  assert.equal(r.rejected, false);
});

test('a buffer experiment substitutes for the residual range', () => {
  const text = 'A random 5-fold split gives 0.931 and grouped folds on 1 deg blocks give 0.881. ' +
               'Withholding every training sample within 25 km of a known deposit gives 0.856.';
  assert.ok(!auditSpatialClaims(text).rules.includes('residual_range_missing'));
});

test('locatability without its grid dependence warns', () => {
  const text = FULL.replace('Buffer precision is', 'Locatability is 3.2 times chance. Buffer precision is');
  assert.ok(auditSpatialClaims(text).rules.includes('locatability_without_grid_caveat'));
});

test('a stated grid dependence satisfies the locatability rule, in either word order', () => {
  for (const caveat of [
    'Locatability is 3.2 times chance but depends on the grid used to define a position.',
    'Locatability is 3.2 times chance; the grid matters and the index is not comparable across studies.',
  ]) {
    const text = FULL.replace('Buffer precision is', `${caveat} Buffer precision is`);
    assert.ok(!auditSpatialClaims(text).rules.includes('locatability_without_grid_caveat'), caveat);
  }
});

test('a proportion with no interval warns', () => {
  const text = FULL.replace('31.2% [26.2, 43.2]', '31.2%');
  assert.ok(auditSpatialClaims(text).rules.includes('proportion_without_interval'));
});

test('a plus-minus form counts as an interval', () => {
  const text = FULL.replace('31.2% [26.2, 43.2]', '31.2% +- 8.5');
  assert.ok(!auditSpatialClaims(text).rules.includes('proportion_without_interval'));
});

test('issues carry a line number and a context', () => {
  const r = auditSpatialClaims('Line one.\nWe obtain an AUC of 0.931.\n');
  assert.equal(r.issues[0].line, 2);
  assert.ok(r.issues[0].context.length > 0);
});

// --- number tracing --------------------------------------------------------

test('thousands separators are one number, not several', () => {
  // The survey counts that broke the first version: scanning decimals and integers separately gave
  // 74 and 408, neither of which matched anything.
  const known = collectKnown({ 'r.txt': '74408\n266599\n' });
  const r = auditNumbers('The survey has 74,408 sites and 266,599 records.', known);
  assert.equal(r.unexplained.length, 0);
  assert.equal(r.traced, 2);
});

test('a stored proportion matches a written percentage', () => {
  const known = collectKnown({ 'r.csv': '0.262\n' });
  const r = auditNumbers('Capture is 26.2% of the withheld deposits.', known);
  assert.equal(r.unexplained.length, 0);
});

test('rounding is never compared coarser than the manuscript writes', () => {
  // round(7.82, 0) is 8.0, which would match any 8 anywhere. The audit must not accept that.
  const known = collectKnown({ 'r.csv': '7.82\n' });
  const r = auditNumbers('The value is 8.', known);
  assert.equal(r.unexplained.length, 1);
});

test('a number that matches nothing is reported with its line', () => {
  const known = collectKnown({ 'r.csv': '0.931\n' });
  const r = auditNumbers('Good 0.931 here.\nBad 0.477 here.', known);
  assert.equal(r.unexplained.length, 1);
  assert.equal(r.unexplained[0].raw, '0.477');
  assert.equal(r.unexplained[0].line, 2);
});

test('an allowlisted external fact is not called an error', () => {
  const known = collectKnown({ 'r.csv': '0.931\n' });
  const r = auditNumbers('The archive holds 74,408 sites.', known, { allow: ['74408'] });
  assert.equal(r.unexplained.length, 0);
  assert.equal(r.traced, 1);
});

// --- combination -----------------------------------------------------------

test('the combined verdict takes the worst of its parts', () => {
  const known = collectKnown({ 'r.csv': '0.931\n' });
  const report = auditAll({ manuscript: 'We obtain an AUC of 0.931.', results: { 'r.csv': '0.931\n' } });
  assert.equal(report.severity, 'REJECT');
  assert.equal(report.scores['spatial-claims'], 'REJECT');
  assert.equal(report.scores.numbers, 'PASS');
  assert.ok(known.size > 0);
});

test('the JSON form is serialisable and keeps the verdict', () => {
  const report = auditAll({ manuscript: FULL });
  const json = report.toJSON();
  assert.equal(json.severity, 'PASS');
  assert.ok(Array.isArray(json.reports));
  assert.doesNotThrow(() => JSON.stringify(json));
});

test('number tracing is skipped cleanly when no results are supplied', () => {
  const report = auditAll({ manuscript: FULL });
  const numbers = report.reports.find((r) => r.kind === 'numbers');
  assert.equal(numbers.checksRun, 0);
  assert.match(numbers.summary(), /skipped/);
});

test('a references section is citations, not results', () => {
  const text = 'The model reaches AUC 0.900.\n\n## References\n\nRoberts et al. (2017). Ecography, 40, 913-929.';
  const report = auditNumbers(text, new Set([0.9]));
  assert.equal(report.unexplained.length, 0);
});

test('digits in URLs, DOIs, versions and years are masked, and the masking is reported', () => {
  const known = collectKnown({ 'r.csv': 'metric,value\nauc,0.922\n' });
  const text = 'In 2026 we used Python 3.14 (https://example.org/records/25386952, doi:10.5281/zenodo.123). AUC 0.922.';
  const report = auditNumbers(text, known);
  assert.equal(report.unexplained.length, 0);
  assert.ok(report.masked.year >= 1);
  assert.ok(report.masked.url >= 1);
  assert.ok(report.masked.tool_version >= 1);
  assert.match(report.summary(), /masked contexts/);
});

test('an en dash range counts as an interval', () => {
  const text = 'Enriched samples are 35.4% of the dataset (interval 2.1–9.5).';
  assert.ok(!auditSpatialClaims(text).rules.includes('proportion_without_interval'));
});