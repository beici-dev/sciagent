// Gaussian output is a log of a calculation, not a data file: the values are scattered through
// the text at fixed phrases. Parsing it means anchoring on those phrases rather than on columns,
// because the column layout changes between revisions and the phrases do not.
import { readFileSync } from 'node:fs';

const NUM = String.raw`(-?\d+\.\d+(?:[DEde][+-]?\d+)?)`;

function num(s) {
  return Number(String(s).replace(/[Dd]/, 'E'));
}

export function parseGaussianLog(text) {
  const lines = text.split(/\r?\n/);
  const out = { route: null, charges: null, energies: [], geometries: [], frequencies: [], normalTermination: false };

  const route = text.match(/^#\S*.*$/m);
  if (route) out.route = route[0].trim();

  const charge = text.match(/Charge\s*=\s*(-?\d+)\s+Multiplicity\s*=\s*(\d+)/);
  if (charge) out.charges = { charge: Number(charge[1]), multiplicity: Number(charge[2]) };

  // SCF Done:  E(RB3LYP) =  -76.4089...   A.U. after   10 cycles
  const scf = new RegExp(String.raw`SCF Done:\s+E\(\S+\)\s*=\s*` + NUM, 'g');
  for (const m of text.matchAll(scf)) out.energies.push(num(m[1]));

  // geometries: "Standard orientation" and "Input orientation" tables, with a dash row after
  const orientRe = /(Standard|Input) orientation:\s*\n\s*-{5,}\s*\n(?:.*\n){3}/g;
  for (const m of text.matchAll(orientRe)) {
    const start = m.index + m[0].length;
    const atoms = [];
    for (const line of lines.slice(0)) { /* placeholder, replaced below */ }
    const tail = text.slice(start).split(/\n/);
    for (const line of tail) {
      const cols = line.trim().split(/\s+/);
      if (cols.length !== 6 || !/^-?\d+$/.test(cols[0])) break;
      atoms.push({
        atomicNumber: Number(cols[1]),
        x: Number(cols[3]), y: Number(cols[4]), z: Number(cols[5]),
      });
    }
    if (atoms.length) out.geometries.push(atoms);
  }

  // Harmonic frequencies: "Frequencies --  1234.5  2345.6"
  for (const m of text.matchAll(/Frequencies --\s+(.+)/g)) {
    for (const f of m[1].trim().split(/\s+/)) {
      const v = Number(f);
      if (Number.isFinite(v)) out.frequencies.push(v);
    }
  }

  out.normalTermination = /Normal termination of Gaussian/.test(text);
  return out;
}

export function readGaussian(path) {
  return parseGaussianLog(readFileSync(path, 'utf8'));
}