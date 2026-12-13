// One registry, so a caller can hand over a path and get the right parser without knowing why.
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { parseGaussianLog } from './gaussian.mjs';
import { parseLammpsData, parseLammpsThermo } from './lammps.mjs';
import { parseKml } from './kml.mjs';
import { parseCif } from './cif.mjs';

function sniff(pathname, text) {
  const ext = path.extname(pathname).toLowerCase();
  if (['.log', '.out', '.fchk'].includes(ext) && /Gaussian|SCF Done|Normal termination/.test(text)) return 'gaussian';
  if (ext === '.kml' || /<kml\b|<Placemark\b/.test(text.slice(0, 2000))) return 'kml';
  if (ext === '.cif' || /^data_/m.test(text.slice(0, 500)) && /_cell_length_a/.test(text)) return 'cif';
  if (ext === '.data' || /^\s*\d+\s+atoms\b/m.test(text)) return 'lammps-data';
  if (/^Step\s+(Temp|PotEng)/m.test(text)) return 'lammps-thermo';
  return null;
}

export const PARSERS = {
  gaussian: parseGaussianLog,
  kml: parseKml,
  cif: parseCif,
  'lammps-data': parseLammpsData,
  'lammps-thermo': parseLammpsThermo,
};

export function parseAuto(pathname, text) {
  if (text == null) text = readFileSync(pathname, 'utf8');
  const kind = sniff(pathname, text);
  if (!kind) return { kind: null, data: null };
  return { kind, data: PARSERS[kind](text) };
}

export function summary(pathname, text) {
  const { kind, data } = parseAuto(pathname, text);
  switch (kind) {
    case 'gaussian':
      return { kind, energies: data.energies.length, geometries: data.geometries.length,
               lastEnergy: data.energies.at(-1) ?? null, normal: data.normalTermination };
    case 'lammps-data':
      return { kind, atoms: data.atoms.length, types: data.atomTypes.length,
               boxX: data.box.x?.length ?? null };
    case 'lammps-thermo':
      return { kind, steps: data.length, first: data[0] ?? null, last: data.at(-1) ?? null };
    case 'kml':
      return { kind, placemarks: data.placemarks.length };
    case 'cif':
      return { kind, formula: data.formula, atoms: data.atoms.length, spaceGroup: data.spaceGroup };
    default:
      return { kind: null };
  }
}