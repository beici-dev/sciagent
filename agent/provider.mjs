// A provider is anything that can take a prompt and stream back text. Keeping the interface this
// small is what lets the same runtime drive a local CLI, an HTTP endpoint, or a test double.
//
//   run({ prompt, cwd, system }) -> AsyncIterable<{ type, text?, data? }>
//
// Event types: 'text' (a chunk of the answer), 'tool' (a tool the agent invoked), 'done' (final).

export const PROVIDERS = new Map();

export function register(name, factory) {
  PROVIDERS.set(name, factory);
}

export function create(name, options = {}) {
  const factory = PROVIDERS.get(name);
  if (!factory) {
    throw new Error(`unknown provider "${name}"; available: ${[...PROVIDERS.keys()].join(', ')}`);
  }
  return factory(options);
}

export async function collect(iterable) {
  let text = '';
  const events = [];
  for await (const ev of iterable) {
    events.push(ev);
    if (ev.type === 'text') text += ev.text;
  }
  return { text, events };
}