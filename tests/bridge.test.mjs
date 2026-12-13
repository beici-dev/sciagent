// End-to-end: the bridge reads a real directory, recognises formats, and the API returns the same
// thing a browser would get. The echo provider keeps this offline and deterministic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildContext, composePrompt, runTask, surveyDirectory } from '../agent/bridge.mjs';
import { create, collect } from '../agent/provider.mjs';
import '../agent/echo.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, 'fixtures');

test('survey finds every fixture and labels its format', () => {
  const files = surveyDirectory(FIXTURES);
  const kinds = Object.fromEntries(files.map((f) => [path.basename(f.path), f.kind]));
  assert.equal(kinds['water.log'], 'gaussian');
  assert.equal(kinds['water.data'], 'lammps-data');
  assert.equal(kinds['thermo.log'], 'lammps-thermo');
  assert.equal(kinds['field.kml'], 'kml');
  assert.equal(kinds['water.cif'], 'cif');
});

test('context counts formats and carries summaries', () => {
  const ctx = buildContext(FIXTURES);
  assert.equal(ctx.byKind.gaussian, 1);
  assert.equal(ctx.byKind.cif, 1);
  const gaussDetail = ctx.details.find((d) => d.kind === 'gaussian');
  assert.equal(gaussDetail.energies, 2);
  assert.equal(gaussDetail.normal, true);
});

test('prompt carries the summaries, not the file contents', () => {
  const ctx = buildContext(FIXTURES);
  const prompt = composePrompt('which calculation converged?', ctx);
  assert.match(prompt, /gaussian: 1/);
  assert.match(prompt, /water\.log/);
  assert.match(prompt, /normal=true/);
  // a prompt that inlined the raw log would dwarf the task text
  assert.ok(prompt.length < 4000, `prompt was ${prompt.length} chars`);
  // the task is the first line: with it at the end a long context buries it
  assert.ok(prompt.startsWith('Task: which calculation converged?'),
            `prompt began with: ${prompt.slice(0, 60)}`);
  assert.ok(prompt.indexOf('Task:') < prompt.indexOf('--- workspace ---'));
});

test('echo provider streams the composed prompt back in pieces', async () => {
  const result = await runTask({ task: 'describe', dir: FIXTURES, provider: 'echo' });
  assert.equal(result.provider, 'echo');
  assert.match(result.text, /Recognised scientific formats/);
  assert.ok(result.events.length > 5, 'expected several text chunks');
  assert.equal(result.events.at(-1).type, 'done');
});

test('an unknown provider is a clear error, not a hang', async () => {
  await assert.rejects(
    () => runTask({ task: 'x', dir: FIXTURES, provider: 'no-such-provider' }),
    /unknown provider/,
  );
});

test('collect concatenates the stream', async () => {
  const p = create('echo');
  const { text } = await collect(p.run({ prompt: 'alpha beta' }));
  assert.equal(text, 'alpha beta');
});