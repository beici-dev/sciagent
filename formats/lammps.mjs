// LAMMPS splits into two things: a data file (a snapshot of the system) and a thermo log (a time
// series). They are parsed separately because they answer different questions.
export function parseLammpsData(text) {
  const out = { atoms: [], counts: {}, box: {}, masses: {}, atomTypes: [] };

  const header = text.match(/(\d+)\s+atoms\b/);
  if (header) out.counts.atoms = Number(header[1]);

  const bounds = [...text.matchAll(/(-?[\d.eE+]+)\s+(-?[\d.eE+]+)\s+(x|y|z)lo\s+(x|y|z)hi/g)];
  for (const m of bounds) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    out.box[m[3]] = { lo, hi, length: hi - lo };
  }

  // Masses section, then Atoms section, both terminated by the next blank-line-separated keyword
  // A LAMMPS data file puts a blank line between a section keyword and its rows, so a blank line
  // right after the header must not end the section. Only a later blank line does.
  const sections = {};
  const lines = text.split(/\r?\n/);
  let current = null;
  let headerJustSeen = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (headerJustSeen) { headerJustSeen = false; continue; }
      current = null;
      continue;
    }
    if (/^[A-Z][A-Za-z ]*$/.test(trimmed)) {
      current = trimmed.toLowerCase().replace(/\s+/g, '-');
      sections[current] = sections[current] || [];
      headerJustSeen = true;
      continue;
    }
    headerJustSeen = false;
    if (current) sections[current].push(trimmed);
  }

  for (const row of sections.masses || []) {
    const [type, mass] = row.split(/\s+/);
    if (type && mass) out.masses[Number(type)] = Number(mass);
  }

  // Atoms: id type x y z (atom_style atomic) — other styles append columns, which are kept raw
  for (const row of sections.atoms || []) {
    const cols = row.split(/\s+/);
    if (cols.length < 5) continue;
    const rec = {
      id: Number(cols[0]), type: Number(cols[1]),
      x: Number(cols[2]), y: Number(cols[3]), z: Number(cols[4]),
      extra: cols.slice(5),
    };
    if (Number.isFinite(rec.x)) {
      out.atoms.push(rec);
      if (!out.atomTypes.includes(rec.type)) out.atomTypes.push(rec.type);
    }
  }
  return out;
}

export function parseLammpsThermo(text) {
  // A thermo table is a header line of column names, then numeric rows, repeated per run.
  const rows = [];
  let columns = null;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) { columns = null; continue; }
    const cols = trimmed.split(/\s+/);
    if (/^Step$/.test(cols[0])) { columns = cols; continue; }
    if (columns && cols.length === columns.length && cols.every((c) => /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(c))) {
      const rec = {};
      columns.forEach((name, i) => { rec[name] = Number(cols[i]); });
      rows.push(rec);
    }
  }
  return rows;
}