// The paper spec: a manuscript whose numbers are slots, not prose.
//
// Every quantitative claim in a manuscript written this way is a reference into a result file. A slot
// that does not resolve stops the build; there is no path from an unresolved slot to an emitted
// document. That is the whole design, and it exists because two published papers in this line of work
// carried numbers that a reader had to do the division to catch.
//
// Slot syntax: {{key}} or {{key.2}} for two decimal places, {{key:.3f}} for an explicit format.
// A slot that appears in square brackets is an interval bound and formats the same way.

// The format hint accepts a trailing % meaning the stored value is a proportion and the manuscript
// prints a percentage. Writing 0.6271 with .1f gives 0.6 percent, which is off by a factor of a
// hundred and reads as a different claim.
const SLOT = /\{\{\s*([a-zA-Z_][\w.]*?)\s*(?::\s*(\.[0-9]+[fd]?%?|[0-9]*\.?[0-9]*[fde]%?))?\s*\}\}/g;

export function parseSpec(text) {
  // Front matter is a YAML-ish header between --- lines. It is parsed shallowly on purpose: a paper
  // header is a handful of scalars and a list, and a full YAML parser is not a dependency here.
  const lines = text.split(/\r?\n/);
  const meta = {};
  let bodyStart = 0;
  if (lines[0]?.trim() === '---') {
    let i = 1;
    for (; i < lines.length && lines[i].trim() !== '---'; i += 1) {
      const m = lines[i].match(/^([a-zA-Z_][\w-]*)\s*:\s*(.*)$/);
      if (!m) continue;
      const [, key, rawValue] = m;
      const value = rawValue.trim();
      if (value.startsWith('[') && value.endsWith(']')) {
        meta[key] = value.slice(1, -1).split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
      } else {
        meta[key] = value.replace(/^["']|["']$/g, '');
      }
    }
    bodyStart = i + 1;
  }
  const body = lines.slice(bodyStart).join('\n');

  // Sections are ## headings. A manuscript without headings is one section.
  const sections = [];
  const parts = body.split(/^##\s+/m);
  if (parts[0].trim()) sections.push({ heading: null, text: parts[0].trim() });
  for (const part of parts.slice(1)) {
    const nl = part.indexOf('\n');
    const heading = nl === -1 ? part.trim() : part.slice(0, nl).trim();
    const sectionText = nl === -1 ? '' : part.slice(nl + 1).trim();
    sections.push({ heading, text: sectionText });
  }

  return { meta, sections, raw: body };
}

/** Every slot referenced anywhere in the spec. */
export function slotsOf(spec) {
  const found = [];
  for (const section of spec.sections) {
    SLOT.lastIndex = 0;
    let m;
    while ((m = SLOT.exec(section.text)) !== null) {
      found.push({ key: m[1], format: m[2] ?? null, section: section.heading, raw: m[0] });
    }
  }
  return found;
}

/** Format a number according to a slot's format hint. */
export function format(value, hint) {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  if (!hint) return String(value);
  if (hint.endsWith('%')) {
    const inner = hint.slice(0, -1);
    const scaled = Number(value) * 100;
    if (!inner) return String(Math.round(scaled));
    // A bare decimal count means fixed point: ".1%" is one decimal place, not one significant digit.
    const shaped = /^\.[0-9]+$/.test(inner) ? inner + 'f' : inner;
    return format(scaled, shaped);
  }
  const m = hint.match(/^\.([0-9]+)([fd])$/);
  if (m) {
    const places = Number(m[1]);
    const spec = m[2] === 'f' ? places : -places;
    return Number(value).toFixed(places);
  }
  const legacy = hint.match(/^([0-9]*)(?:\.([0-9]+))?([fde])$/);
  if (legacy) {
    const places = Number(legacy[2] ?? 0);
    // The type letter matters: `.1e` asks for scientific notation. Using toFixed here turned
    // 1.0e-10 into "0.0", which is a different claim and an obviously wrong p-value.
    if (legacy[3] === 'e') return Number(value).toExponential(places);
    if (legacy[3] === 'd') return Number(value).toFixed(0);
    return Number(value).toFixed(places);
  }
  return String(value);
}

export { SLOT };