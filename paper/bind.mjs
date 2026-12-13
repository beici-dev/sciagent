// Bind the slots in a spec to values that a result file actually contains.
//
// The binding step is where a paper either becomes supportable or does not get written. A slot that
// resolves to nothing is reported with its section and its line; the build fails. There is no
// fallback, no placeholder, and no "TBD": a slot that does not resolve is a claim the data do not
// support, and printing it anyway is the failure this module exists to prevent.

import { slotsOf, format } from './spec.mjs';

/**
 * Flatten a manifest into dotted keys.
 *
 * A manifest is any JSON object; nested objects become "a.b" keys. Arrays are left alone, because a
 * slot pointing into an array is almost always a mistake worth reporting.
 */
export function flatten(manifest, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(manifest ?? {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

export function bind(spec, manifest) {
  const flat = flatten(manifest);
  const bound = [];
  const missing = [];

  const sections = spec.sections.map((section) => {
    const text = section.text.replace(/\{\{\s*([a-zA-Z_][\w.]*?)\s*(?::\s*(\.[0-9]+[fd]?%?|[0-9]*\.?[0-9]*[fde]%?))?\s*\}\}/g,
      (raw, key, hint, offset) => {
        if (!(key in flat)) {
          const before = section.text.slice(0, offset);
          const line = before.split('\n').length;
          missing.push({ key, section: section.heading, line, raw });
          return raw; // leave it visible so the failure is legible in the report
        }
        const value = format(flat[key], hint ?? null);
        if (value === null) {
          missing.push({ key, section: section.heading, line: 0, raw, reason: 'value is null or NaN' });
          return raw;
        }
        bound.push({ key, value, section: section.heading });
        return value;
      });
    return { ...section, text };
  });

  // A slot the pattern does not match is invisible to the binder and survives into the manuscript as
  // literal braces. That happened: keys containing a space or a hyphen ("families.Porphyry Cu.auc")
  // never matched, so the build reported every slot bound while the output still contained {{...}}.
  // Any brace left after binding is a slot that did not resolve, whatever the reason.
  for (const section of sections) {
    const leftovers = section.text.match(/\{\{[^}]*\}\}/g);
    if (!leftovers) continue;
    const alreadyReported = new Set(missing.map((m) => m.key));
    for (const raw of leftovers) {
      // The brace slice still carries the format hint ("key:.3f"); stripping it lets this scan
      // recognise a slot the replace callback already reported under the bare key.
      const key = raw.slice(2, -2).split(':')[0].trim();
      // A slot that failed to resolve is already in the list; this scan exists for the ones the
      // pattern never matched at all, and reporting both would double-count.
      if (alreadyReported.has(key)) continue;
      missing.push({ key, section: section.heading, line: 0, raw,
                     reason: 'left in the output: the key did not match a manifest entry' });
    }
  }

  return {
    ok: missing.length === 0,
    meta: spec.meta,
    sections,
    bound,
    missing,
    // Every distinct key the manuscript relies on. Useful for a coverage check: a manifest entry no
    // section references is a measurement the paper does not report.
    usedKeys: [...new Set(bound.map((b) => b.key))],
    summary() {
      if (this.ok) return `${bound.length} slots bound across ${sections.length} sections.`;
      const lines = [`${missing.length} slots did not resolve:`];
      for (const m of missing) {
        lines.push(`  {{${m.key}}} in "${m.section ?? 'preamble'}" line ${m.line}${m.reason ? ` (${m.reason})` : ''}`);
      }
      lines.push('The manuscript was not emitted. A slot that does not resolve is a claim the data do not support.');
      return lines.join('\n');
    },
  };
}

/** Render a bound spec back to markdown. */
export function toMarkdown(bound) {
  const lines = [];
  if (bound.meta.title) {
    lines.push(`# ${bound.meta.title}`, '');
    if (bound.meta.authors) lines.push(String(bound.meta.authors), '');
  }
  for (const section of bound.sections) {
    if (section.heading) lines.push(`## ${section.heading}`, '');
    if (section.text) lines.push(section.text, '');
  }
  return lines.join('\n').trim() + '\n';
}

export { slotsOf };