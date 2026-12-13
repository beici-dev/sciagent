// A deterministic provider. It exists so the bridge can be tested without a network call, and so a
// misconfigured real provider shows up as one failing test rather than as a hang.
import { register } from './provider.mjs';

register('echo', () => ({
  name: 'echo',
  async *run({ prompt, system }) {
    const reply = system ? `${system}: ${prompt}` : prompt;
    for (const word of reply.split(/(\s+)/)) {
      if (word) yield { type: 'text', text: word };
    }
    yield { type: 'done', data: { provider: 'echo', chars: reply.length } };
  },
}));