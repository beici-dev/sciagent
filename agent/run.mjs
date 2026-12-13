#!/usr/bin/env node
// CLI entry: point it at a directory and a task.
//
//   node agent/run.mjs --dir . --provider echo "summarise this workspace"
//   node agent/run.mjs --dir . --provider claude-cli "which file has the best geometry"
import { parseArgs } from 'node:util';
import { runTask } from './bridge.mjs';

const { values, positionals } = parseArgs({
  options: {
    dir: { type: 'string', default: process.cwd() },
    provider: { type: 'string', default: 'echo' },
    'dry-run': { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
  },
  allowPositionals: true,
});

const task = positionals.join(' ') || 'Describe what is in this workspace.';
const result = await runTask({ task, dir: values.dir, provider: values.provider });

if (values['dry-run']) {
  console.log(result.prompt);
} else if (values.json) {
  console.log(JSON.stringify({ provider: result.provider, text: result.text,
                               byKind: result.context.byKind }, null, 1));
} else {
  process.stdout.write(result.text.endsWith('\n') ? result.text : result.text + '\n');
}