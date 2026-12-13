// CIF is a loop-based format: a series of `_tag value` pairs and `loop_` blocks whose columns are
// declared by the order of the tags. Crystal structures live in the atom_site loop.
export function parseCif(text) {
  const lines = text.split(/\r?\n/);
  const fields = {};
  const loops = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trim();

    if (!line || line.startsWith('#')) { i++; continue; }
    if (line.startsWith('data_')) { fields['_data'] = line.slice(5).trim(); i++; continue; }

    if (/^loop_$/i.test(line)) {
      i++;
      const tags = [];
      while (i < lines.length && lines[i].trim().startsWith('_')) { tags.push(lines[i].trim()); i++; }
      const rows = [];
      while (i < lines.length) {
        const body = lines[i].trim();
        if (!body || body.startsWith('#') || body.startsWith('_') || /^loop_$/i.test(body) || body.startsWith('data_')) break;
        rows.push(body);
        i++;
      }
      // values may be quoted, so split respecting quotes
      const split = (s) => (s.match(/'(?:[^']*)'|"(?:[^"]*)"|\S+/g) || []).map((v) => v.replace(/^['"]|['"]$/g, ''));
      const parsed = rows.map((r) => {
        const cells = split(r);
        const rec = {};
        tags.forEach((tag, k) => { rec[tag] = cells[k] ?? null; });
        return rec;
      });
      loops.push({ tags, rows: parsed });
      continue;
    }

    if (line.startsWith('_')) {
      const sp = line.search(/\s/);
      if (sp === -1) { fields[line] = null; i++; continue; }
      fields[line.slice(0, sp)] = line.slice(sp).trim().replace(/^['"]|['"]$/g, '');
      i++;
      continue;
    }
    i++;
  }

  const atomLoop = loops.find((l) => l.tags.some((t) => t.startsWith('_atom_site.')));
  const atoms = (atomLoop?.rows ?? []).map((r) => ({
    label: r['_atom_site.label'] ?? r['_atom_site.auth_atom_id'] ?? null,
    element: r['_atom_site.type_symbol'] ?? null,
    x: Number(r['_atom_site.Cartn_x'] ?? r['_atom_site.fract_x']),
    y: Number(r['_atom_site.Cartn_y'] ?? r['_atom_site.fract_y']),
    z: Number(r['_atom_site.Cartn_z'] ?? r['_atom_site.fract_z']),
  })).filter((a) => Number.isFinite(a.x));

  return {
    data: fields['_data'] ?? null,
    formula: fields['_chemical_formula_sum'] ?? null,
    cell: {
      a: Number(fields['_cell_length_a']), b: Number(fields['_cell_length_b']),
      c: Number(fields['_cell_length_c']), alpha: Number(fields['_cell_angle_alpha']),
      beta: Number(fields['_cell_angle_beta']), gamma: Number(fields['_cell_angle_gamma']),
    },
    spaceGroup: fields['_symmetry_space_group_name_H-M'] ?? null,
    atoms,
    fields,
    loops,
  };
}