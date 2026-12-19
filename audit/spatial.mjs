// Claim-level audit for a spatial prediction result.
//
// This is the half of a paper that no existing tool checks. A number can trace perfectly to a result
// file and still mislead: on a public British Columbia geochemical survey the same data gives AUC
// 0.931 under a random 5-fold split, 0.881 under grouped folds on 1-degree blocks, and 0.856 when
// every training sample within 25 km of a known deposit is withheld. A paper that prints the first
// without the second is not wrong about the arithmetic, it is wrong about the claim.
//
// The rules below are not style advice. Each one is a failure this line of work hit and measured.

const NUMWORD = '(?:k|one|two|three|four|five|six|seven|eight|nine|ten|twelve|\\d+)';
const FOLD = `${NUMWORD}\\s*[- ]?fold`;

export const PATTERNS = {
  auc: /\b(?:AUC|auROC|AUROC)\b[^.\n]{0,40}?(\d?\.\d{2,4})|(\d?\.\d{2,4})[^.\n]{0,20}?\b(?:AUC|auROC|AUROC)\b/i,
  random: new RegExp(
    `(?:\\brandom(?:ly)?\\s+(?:\\w+\\s+){0,3}?(?:split|cross[- ]?validation|partition|folds?|${FOLD})` +
    `|\\b${FOLD}\\b` +
    `|\\bleave[- ]one[- ]out\\b` +
    `|\\bshuffl\\w*\\s+(?:split|folds?))`, 'i'),
  blocked: /\bblock(?:ed)?\s*(?:cv|cross[- ]?validation|folds?|partition|split)?\b|\bspatial(?:ly)?\s+(?:block(?:ed)?|grouped|aware)\b|\bgrouped\s+(?:cv|cross[- ]?validation|folds?)\b|\bcontiguous\s+(?:blocks?|folds?)\b/i,
  buffer: /\b(?:buffer(?:ed)?|withhold\w*|held[- ]out\s+deposits?|target[- ]withhold\w*|distance[- ]threshold\w*|excluded?\s+within)\b/i,
  blockSize: /\b\d+(?:\.\d+)?\s*(?:deg(?:ree)?s?|°)\b|\b\d+(?:\.\d+)?\s*km\b/i,
    // The window must allow a decimal point: a range of "118.5 km" contains one, and an
    // earlier version excluded dots to avoid crossing a sentence boundary, which made the
    // rule fire on every correctly reported range.
    range: /\b(?:range|correlation\s+length|variogram|effective\s+range)\b[^\n]{0,40}?\bkm\b/i,
  locatability: /\blocatabilit\w*\b/i,
  gridCaveat: /\b(?:grid|bin(?:ning|size)?|resolution)\b[^\n]{0,80}?\b(?:depend\w*|sensitive|varies|not\s+comparable)\b|\b(?:depend\w*|sensitive|varies)\b[^\n]{0,80}?\b(?:grid|bin(?:ning|size)?|resolution)\b/i,
  // An interval written as brackets, as a plus-minus in either glyph, or as a parenthesised range.
  interval: /\[\s*\d*\.?\d+\s*,\s*\d*\.?\d+\s*\]|\(\s*\d*\.?\d+\s*,\s*\d*\.?\d+\s*\)|(?:±|\+[-\u2212])\s*\d|\d*\.?\d+\s*\u2013\s*\d*\.?\d+/,
  proportion: /(\d{1,3}(?:\.\d)?)\s*%/g,
};

const RULES = {
  auc_without_stated_split: {
    severity: 'REJECT',
    detail: 'an AUC is reported and no validation scheme is described anywhere; name the split, ' +
            'because on spatially autocorrelated data the same data gives 0.931 shuffled and 0.881 blocked',
  },
  unpaired_random_score: {
    severity: 'REJECT',
    detail: 'a random split is reported with no blocked split anywhere in the text; report grouped ' +
            'folds on contiguous blocks alongside it',
  },
  block_size_unstated: {
    severity: 'REJECT',
    detail: 'blocked validation is reported without a block size; state it in degrees and in kilometres',
  },
  residual_range_missing: {
    severity: 'WARN',
    detail: 'neither a residual range in kilometres nor a buffer experiment is reported; the paper ' +
            'establishes that a gap exists but not what sets its size',
  },
  locatability_without_grid_caveat: {
    severity: 'WARN',
    detail: 'the locatability index is reported without its grid dependence; the same features gave ' +
            '1.76x and 3.72x under different binning, so it is not comparable across papers',
  },
  proportion_without_interval: {
    severity: 'WARN',
    detail: 'a proportion is reported without an interval; with small positive counts the interval is ' +
            'wide enough that differences inside it are not differences',
  },
};

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) if (text[i] === '\n') line += 1;
  return line;
}

function contextOf(text, index, width = 90) {
  const start = Math.max(0, index - Math.floor(width / 2));
  return text.slice(start, start + width).replace(/\s+/g, ' ').trim();
}

export function auditSpatialClaims(text) {
  const issues = [];
  let checksRun = 0;
  const add = (rule, index) => {
    issues.push({ rule, severity: RULES[rule].severity, line: lineOf(text, index),
                  context: contextOf(text, index), detail: RULES[rule].detail });
  };
  const at = (re) => { const m = re.exec(text); return m ? m.index : -1; };

  const aucAt = at(PATTERNS.auc);
  const randomAt = at(PATTERNS.random);
  const blockedAt = at(PATTERNS.blocked);
  const bufferAt = at(PATTERNS.buffer);
  const hasRandom = randomAt >= 0;
  const hasBlocked = blockedAt >= 0;
  const hasBuffer = bufferAt >= 0;
  checksRun += 3;

  // A score with no stated scheme is the worst case and the most common one.
  if (aucAt >= 0 && !hasRandom && !hasBlocked && !hasBuffer) add('auc_without_stated_split', aucAt);
  if (hasRandom && !hasBlocked) add('unpaired_random_score', randomAt);
  if (hasBlocked && !PATTERNS.blockSize.test(text)) add('block_size_unstated', blockedAt);
  if ((hasBlocked || hasRandom) && !PATTERNS.range.test(text) && !hasBuffer) {
    add('residual_range_missing', hasBlocked ? blockedAt : randomAt);
  }

  const locAt = at(PATTERNS.locatability);
  if (locAt >= 0) {
    checksRun += 1;
    if (!PATTERNS.gridCaveat.test(text)) add('locatability_without_grid_caveat', locAt);
  }

  PATTERNS.proportion.lastIndex = 0;
  let m;
  while ((m = PATTERNS.proportion.exec(text)) !== null) {
    checksRun += 1;
    const window = text.slice(Math.max(0, m.index - 120), m.index + m[0].length + 120);
    if (!PATTERNS.interval.test(window)) {
      add('proportion_without_interval', m.index);
      break; // one instance makes the point; the rest is noise
    }
  }

  return finish(issues, checksRun);
}

function finish(issues, checksRun) {
  const rejected = issues.some((i) => i.severity === 'REJECT');
  const severity = rejected ? 'REJECT' : (issues.length ? 'WARN' : 'PASS');
  return {
    kind: 'spatial-claims',
    severity,
    rejected,
    checksRun,
    issues,
    rules: [...new Set(issues.map((i) => i.rule))],
    summary() {
      if (!issues.length) return `${checksRun} claim checks run, none triggered.`;
      const lines = [`${checksRun} claim checks run, ${issues.length} triggered:`];
      for (const i of issues) lines.push(`  [${i.severity}] ${i.rule} (line ${i.line}): ${i.detail}`);
      return lines.join('\n');
    },
  };
}
