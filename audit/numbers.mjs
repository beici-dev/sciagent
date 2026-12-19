// Number traceability audit.
//
// A decimal in a manuscript that no stored value rounds to is either an arithmetic derivation the
// text should show, or an error. This module finds the ones that are neither.
//
// Two traps, both hit in practice:
//
//   Rounding at coarser precision than the manuscript writes. round(7.82, 0) is 8.0, which matches
//   any 8 in any file; an audit that accepts that reports coincidence as provenance.
//
//   Comparing only one representation. Results are usually stored as proportions and written as
//   percentages. A stored 0.262 must match a written 26.2, or every percentage escapes the check.

export const DEFAULT_TOLERANCE = 0.005;

// Numbers are scanned through one pattern that understands thousands separators. Scanning decimals
// and integers separately split "74,408" into 74 and 408, which then failed to match anything and
// showed up as two unexplained numbers. Real manuscripts write 74,408.
const NUMBER_RE = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d{1,6}|\d+/g;

// Digits in these contexts are not measurements: URLs, DOIs, version strings and years.
// Each match is replaced by spaces of the same length, so line numbers and indices stay valid.
// Masking is counted and reported, so the decision is visible rather than silent.
const MASK_PATTERNS = [
  ['url', /(?:https?:\/\/|www\.)\S+/gi],
  ['doi', /\b10\.\d{4,9}\/[^\s)\]]+/g],
  ['version', /\bv\d+(?:\.\d+)+/gi],
  ['tool_version', /\b(?:python|node|npm|cmake|gcc|g\+\+|clang|cuda|opencode)\s+v?\d+(?:\.\d+)*/gi],
  ['year', /(?<![\d.])(?:19|20)\d{2}(?![\d.])/g],
];

function maskContexts(text) {
  const masked = {};
  let out = text;
  for (const [name, re] of MASK_PATTERNS) {
    out = out.replace(re, (m) => {
      masked[name] = (masked[name] ?? 0) + 1;
      return ' '.repeat(m.length);
    });
  }
  return { text: out, masked };
}

function parseNumber(raw) {
  return Number(raw.replace(/,/g, ''));
}

function* numbers(text) {
  NUMBER_RE.lastIndex = 0;
  let m;
  while ((m = NUMBER_RE.exec(text)) !== null) {
    const raw = m[0];
    yield {
      raw,
      value: parseNumber(raw),
      index: m.index,
      places: raw.includes('.') ? raw.split('.')[1].length : 0,
    };
  }
}

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) if (text[i] === '\n') line += 1;
  return line;
}

/**
 * Collect every number a set of result files contains, at full stored precision.
 * @param {Record<string, string>} sources  filename -> contents
 */
export function collectKnown(sources) {
  const values = new Set();
  for (const text of Object.values(sources)) {
    for (const n of numbers(text)) values.add(n.value);
  }
  return values;
}

/**
 * Audit a manuscript against known values.
 *
 * @param {string} manuscript
 * @param {Set<number>} known
 * @param {{tolerance?: number, allow?: string[]}} options  allow lists raw tokens that describe\n *   external datasets rather than results
 */
export function auditNumbers(manuscript, known, options = {}) {
  const tolerance = options.tolerance ?? DEFAULT_TOLERANCE;
  // Numbers that describe an external dataset rather than a result: "74,408 sites" from a survey
  // description cannot trace to a file this repository produces, and should not be called an error.
  // Compared by value, not by token: an allow entry written 74408 must match a manuscript that\n  // writes 74,408, and splitting the list on commas would break exactly those numbers.\n  const allow = new Set((options.allow ?? []).map((v) => parseNumber(String(v))));
  // Compared by value, not by token: an allow entry written 74408 must match a manuscript
  // that writes 74,408, and splitting the list on commas would break exactly those numbers.
  const allow = new Set((options.allow ?? []).map((v) => parseNumber(String(v))));
  const traced = [];
  const unexplained = [];
  let checked = 0;

  // A References section is citations, not results: page ranges, volumes and years cannot trace to
  // a result file. Audit the body before it and leave the bibliography alone.
  const ref = manuscript.search(/^#{1,3}\s*(references|bibliography|works cited)\s*$/im);
  const body = ref === -1 ? manuscript : manuscript.slice(0, ref);
  const { text: maskedBody, masked } = maskContexts(body);
  const candidates = [...numbers(maskedBody)];

  for (const c of candidates) {
    checked += 1;
    let hit = null;
    for (const k of known) {
        // Match at the precision the manuscript writes, but never at a coarser one. A stored
        // 7.82 must not match a written 8 just because 7.82 rounds to 8: that is the coincidence
        // this audit exists to catch, not a provenance trail.
        const storedPlaces = Number.isInteger(k) ? 0 : (String(k).split('.')[1] ?? '').length;
        if (c.places >= storedPlaces) {
          const rounded = Number(k.toFixed(c.places));
          if (Math.abs(rounded - c.value) < 1e-9) { hit = k; break; }
        }
      // The same quantity written as a percentage, or as a proportion.
      const scaled = c.places === 0 ? null : Number((k * 100).toFixed(c.places));
      if (scaled !== null && Math.abs(scaled - c.value) < 1e-9) { hit = k; break; }
      if (Math.abs(k - c.value) <= tolerance * Math.max(1, Math.abs(c.value))) { hit = k; break; }
    }
    if (hit === null && allow.has(c.value)) {
      traced.push({ raw: c.raw, value: c.value, matched: null, allowed: true });
      continue;
    }
    if (hit === null) {
      unexplained.push({ raw: c.raw, value: c.value, line: lineOf(manuscript, c.index) });
    } else {
      traced.push({ raw: c.raw, value: c.value, matched: hit });
    }
  }

  return {
    kind: 'numbers',
    severity: unexplained.length === 0 ? 'PASS' : (unexplained.length / Math.max(1, checked) > 0.1 ? 'REJECT' : 'WARN'),
    rejected: unexplained.length / Math.max(1, checked) > 0.1,
    checksRun: checked,
    checked,
    traced: traced.length,
    unexplained,
    masked,
    issues: unexplained.map((u) => ({
      rule: 'unexplained_number',
      severity: 'WARN',
      line: u.line,
      context: `value ${u.raw}`,
      detail: `no stored value rounds to ${u.raw} at the precision written; either show the derivation or fix the number`,
    })),
    rules: unexplained.length ? ['unexplained_number'] : [],
    summary() {
      const ctx = Object.entries(masked);
      const ctxLine = ctx.length
        ? `\n  masked contexts: ${ctx.map(([k, v]) => `${k} ${v}`).join(', ')}`
        : '';
      if (!unexplained.length) return `${checked} numbers checked, all traced.${ctxLine}`;
      const head = `${checked} numbers checked, ${traced.length} traced, ${unexplained.length} unexplained:`;
      const lines = [head];
      for (const u of unexplained.slice(0, 20)) lines.push(`  line ${u.line}: ${u.raw}`);
      if (unexplained.length > 20) lines.push(`  ... and ${unexplained.length - 20} more`);
      if (ctxLine) lines.push(ctxLine.trim());
      return lines.join('\n');
    },
  };
}
