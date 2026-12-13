import assert from 'node:assert/strict';
import test from 'node:test';
import { createHistorySearchTool, type HistoryScope } from '../src/ai-tools-history.ts';
import { sshConversationHost } from '../src/ai-conversation-host.ts';
import { conversationNotesKey, targetNotesKey } from '../src/ai-host-notes.ts';
import type { ConversationSummary } from '../src/ai-chat-history-store.ts';
import type { ToolContext } from '../src/ai-tools-core.ts';

const host = sshConversationHost('Web', 22);
const ctx = {} as ToolContext;
const row = (title: string, updatedAt = 1): ConversationSummary => ({
  id: title, title, hostBinding: host, updatedAt, createdAt: 1, messageCount: 1, searchText: 'NGINX 证书续签',
});
function tool(overrides: Partial<HistoryScope> = {}) {
  return createHistorySearchTool({
    host, conversationId: 'active', isCurrent: () => true,
    load: async () => [row('private')], approve: async () => true, ...overrides,
  });
}

test('locked host wins over first or focused pane, with no fallback on close', () => {
  const panes = [
    { paneNumber: 1, isSSH: false, serverInfo: null },
    { paneNumber: 2, isSSH: true, serverInfo: 'deploy@WEB:22' },
    { paneNumber: 3, isSSH: true, serverInfo: '' },
  ];
  assert.equal(targetNotesKey(panes, 2), conversationNotesKey(host));
  assert.equal(targetNotesKey(panes, 1), conversationNotesKey({ kind: 'local' }));
  assert.equal(targetNotesKey(panes, 3), null);
  assert.equal(targetNotesKey(panes.slice(0, 1), 2), null);
  assert.equal(targetNotesKey(panes, null), null);
});

test('preview and response exclude other hosts, ports, unbound and active chats', async () => {
  let preview = '';
  const search = tool({
    load: async () => [
      row('active'), { ...row('unbound'), hostBinding: undefined },
      { ...row('local'), hostBinding: { kind: 'local' } },
      { ...row('other'), hostBinding: sshConversationHost('db', 22) },
      { ...row('port'), hostBinding: sshConversationHost('web', 2222) },
      { ...row('partial'), searchText: 'nginx' }, row('match'),
    ],
    approve: async text => { preview = text; return true; },
  });
  const result = await search.execute({ query: 'Nginx 续签' }, ctx);
  for (const text of [preview, String(result)]) {
    assert.match(text, /match/);
    assert.doesNotMatch(text, /active|unbound|local|other|port|partial/);
  }
});

test('decline, abort, or scope change during review never exposes excerpts', async () => {
  for (const reason of ['declined', 'abort', 'changed']) {
    let current = true;
    const controller = new AbortController();
    const search = tool({ isCurrent: () => current, approve: async () => {
      if (reason === 'abort') controller.abort();
      if (reason === 'changed') current = false;
      return reason !== 'declined';
    } });
    const result = await search.execute({ query: 'nginx' }, { abortSignal: controller.signal } as ToolContext);
    assert.doesNotMatch(String(result), /private|续签/);
  }
});

test('invalid queries, target overrides and disabled history never load the index', async () => {
  const load = async () => assert.fail('unexpected read');
  for (const args of [{ query: '' }, { query: 'a '.repeat(7) }, { query: 'a'.repeat(121) }, { query: 'ok', pane: 2 }]) {
    await tool({ load }).execute(args, ctx);
  }
  await tool({ load, isCurrent: () => false }).execute({ query: 'ok' }, ctx);
});

test('latest three excerpts only, sanitize controls and cap preview', async () => {
  const search = tool({
    load: async () => [1, 3, 4, 2].map(i => ({ ...row('item' + i + '\u202e' + 'x'.repeat(100), i),
      searchText: 'nginx ' + 'y'.repeat(5000) })),
    approve: async text => {
      assert.ok(text.length < 1100);
      assert.doesNotMatch(text, /\u202e|item1/);
      assert.match(text, /item4.*item3.*item2/s);
      return true;
    },
  });
  assert.match(String(await search.execute({ query: 'nginx' }, ctx)), /item4/);
});

test('no matches and stale reads do not show a dialog', async () => {
  const approve = async () => assert.fail('unexpected preview');
  await tool({ approve }).execute({ query: 'missing' }, ctx);
  let current = true;
  await tool({ approve, isCurrent: () => current, load: async () => {
    current = false;
    return [row('secret')];
  } }).execute({ query: 'nginx' }, ctx);
});

test('a declined or approved preview closes history for this turn', async () => {
  for (const accepted of [true, false]) {
    let reads = 0;
    const search = tool({ load: async () => { reads++; return [row('private')]; }, approve: async () => accepted });
    await search.execute({ query: 'nginx' }, ctx);
    assert.doesNotMatch(String(await search.execute({ query: '续签' }, ctx)), /private/);
    assert.equal(reads, 1);
  }
});
