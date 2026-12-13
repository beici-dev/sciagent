// The parsers are tested against files in the shape the real tools emit, including the parts that
// make them annoying: Gaussian's dash-delimited orientation block, CIF's quoted values, LAMMPS's
// section keywords. A parser that only works on tidy input is not a parser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { parseGaussianLog } from '../formats/gaussian.mjs';
import { parseLammpsData, parseLammpsThermo } from '../formats/lammps.mjs';
import { parseKml, boundsOf } from '../formats/kml.mjs';
import { parseCif } from '../formats/cif.mjs';
import { parseAuto, summary } from '../formats/index.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const fx = (name) => path.join(HERE, 'fixtures', name);
const text = (name) => readFileSync(fx(name), 'utf8');

test('gaussian: every SCF energy is collected, in order', () => {
  const r = parseGaussianLog(text('water.log'));
  assert.equal(r.energies.length, 2);
  assert.ok(Math.abs(r.energies[0] - -76.408954321) < 1e-9);
  assert.ok(Math.abs(r.energies[1] - -76.4197374) < 1e-9);
});

test('gaussian: geometry has the right atoms and coordinates', () => {
  const r = parseGaussianLog(text('water.log'));
  assert.equal(r.geometries.length, 1);
  const atoms = r.geometries[0];
  assert.equal(atoms.length, 3);
  assert.equal(atoms[0].atomicNumber, 8);
  assert.ok(Math.abs(atoms[0].z - 0.1173) < 1e-6);
  assert.equal(atoms[1].atomicNumber, 1);
});

test('gaussian: frequencies and termination flag', () => {
  const r = parseGaussianLog(text('water.log'));
  assert.deepEqual(r.frequencies.map((f) => Math.round(f)), [1712, 3914, 4022]);
  assert.equal(r.normalTermination, true);
  assert.equal(r.charges.charge, 0);
});

test('lammps data: box, masses and atoms', () => {
  const r = parseLammpsData(text('water.data'));
  assert.equal(r.counts.atoms, 3);
  assert.equal(r.box.x.length, 10);
  assert.equal(r.box.z.hi, 10);
  assert.equal(r.masses[1], 15.999);
  assert.equal(r.atoms.length, 3);
  assert.deepEqual(r.atomTypes.sort(), [1, 2]);
  assert.ok(Math.abs(r.atoms[2].x - 3) < 1e-9);
});

test('lammps thermo: rows parsed as records', () => {
  const r = parseLammpsThermo(text('thermo.log'));
  assert.equal(r.length, 3);
  assert.equal(r[0].Step, 0);
  assert.equal(r.at(-1).Temp, 302.4);
  assert.ok(Math.abs(r[1].PotEng - -1233.1) < 1e-9);
});

test('kml: placemarks with point and line geometries', () => {
  const r = parseKml(text('field.kml'));
  assert.equal(r.placemarks.length, 2);
  assert.equal(r.placemarks[0].name, 'Sulphide showing A');
  assert.equal(r.placemarks[0].geometries[0].kind, 'Point');
  assert.ok(Math.abs(r.placemarks[0].geometries[0].coords[0].lon - -119.94207) < 1e-9);
  assert.equal(r.placemarks[1].geometries[0].kind, 'LineString');
  assert.equal(r.placemarks[1].geometries[0].coords.length, 2);
});

test('kml: bounds span every coordinate', () => {
  const b = boundsOf(parseKml(text('field.kml')));
  assert.equal(b.points, 3);
  assert.ok(b.west <= -119.94207 && b.east >= -119.93);
});

test('cif: cell, formula, space group and atoms', () => {
  const r = parseCif(text('water.cif'));
  assert.equal(r.formula, 'H2 O1');
  assert.equal(r.cell.a, 5.0);
  assert.equal(r.spaceGroup, 'P 1');
  assert.equal(r.atoms.length, 3);
  assert.equal(r.atoms[0].element, 'O');
  assert.ok(Math.abs(r.atoms[2].z - 0.2) < 1e-9);
});

test('registry: identifies each format from the file itself', () => {
  const cases = [
    ['water.log', 'gaussian'],
    ['water.data', 'lammps-data'],
    ['thermo.log', 'lammps-thermo'],
    ['field.kml', 'kml'],
    ['water.cif', 'cif'],
  ];
  for (const [file, expected] of cases) {
    const { kind } = parseAuto(fx(file), text(file));
    assert.equal(kind, expected, `${file} was read as ${kind}`);
  }
});

test('registry: an unknown file is reported as unknown, not guessed', () => {
  const { kind } = parseAuto('notes.txt', 'just some prose about rocks\n');
  assert.equal(kind, null);
});

test('summary: one line per format, no parser-specific shapes leaking out', () => {
  assert.equal(summary(fx('water.log'), text('water.log')).energies, 2);
  assert.equal(summary(fx('water.data'), text('water.data')).atoms, 3);
  assert.equal(summary(fx('field.kml'), text('field.kml')).placemarks, 2);
  assert.equal(summary(fx('water.cif'), text('water.cif')).formula, 'H2 O1');
});