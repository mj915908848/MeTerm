import { createRequire } from "node:module";
import assert from 'node:assert/strict';
import test from 'node:test';
import { InlineCompletion } from '../src/cmd-completion.ts';
import { CompletionIndex } from '../src/cmd-completion-data.ts';
import { canSuggest, suggestCommand } from '../src/cmd-completion-history.ts';

const entry = (command: string, cwd = '') => ({ command, cwd, source: 'manual' as const, timestamp: 1 });

test('same directory outranks recent host commands, no cross-host fallback', () => {
  const index = new CompletionIndex();
  index.loadHistory(['git push private']);
  index.loadTldr(['git']);
  const fallback = () => index.getMatches('gi', 1, 'tldr')[0]?.text ?? null;
  const history = [entry('git status'), entry('git log', '/repo')];
  assert.equal(suggestCommand('gi', '/repo', history, fallback), 'git log');
  assert.equal(suggestCommand('gi', '/tmp', history, fallback), 'git status');
  assert.equal(suggestCommand('gi', '', [], fallback), 'git');
  assert.equal(suggestCommand('git ', '', [], () => null), null);
  assert.equal(suggestCommand('git ', '', [entry('github')], fallback), null);
});

test('no invisible input, password prompts, control sequences or common credentials', () => {
  for (const row of ['Password: gi', '请输入密码：gi', 'OTP: gi', '$ ', '$ g']) {
    assert.equal(canSuggest('gi', row), false);
  }
  assert.equal(canSuggest(' gi', '$  gi'), false);
  for (const command of ['git status\nexit', 'git status\r', 'git \x1b[A', 'git --token abc',
    'git https://u:p@host', 'git API_KEY=abc', 'git \u202eabc']) {
    assert.equal(suggestCommand('gi', '', [entry(command)], () => null), null);
  }
});

function fixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  Object.assign(globalThis, { window: globalThis, document: { createElement: () => ({ style: {}, offsetWidth: 40 }) } });
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  let input, parsed, scroll;
  let row = '$ ';
  let history = [entry('docker compose up -d')];
  const pasted: string[] = [];
  const buf = {
    baseY: 200, viewportY: 200, cursorY: 3, cursorX: 2, type: 'normal',
    getLine: (y: number) => y !== 203 ? undefined : {
      translateToString: (_trim: boolean, start = 0, end?: number) => row.slice(start, end),
    },
  };
  const disposable = { dispose() {} };
  const terminal = {
    buffer: { active: buf }, cols: 80, rows: 24, options: { fontSize: 14 },
    hasSelection: () => false,
    onWriteParsed(fn) { parsed = fn; return disposable; },
    onScroll(fn) { scroll = fn; return disposable; },
    onResize: () => disposable,
    paste(value) { pasted.push(value); input('\x1b[200~' + value + '\x1b[201~'); },
  };
  const container = {
    getBoundingClientRect: () => ({ width: 800, height: 480, left: 0, top: 0 }),
    querySelector: () => container, appendChild() {},
  };
  const ic = new InlineCompletion(terminal, container, fn => { input = fn; return () => {}; },
    new CompletionIndex(), prefix => suggestCommand(prefix, '', history, () => null));
  ic.attach();
  return {
    ic, buf, pasted, input, scroll,
    clearHistory() { history = []; },
    echo(line: string, x = line.length) { row = line; buf.cursorX = x; parsed(); },
    tick() { t.mock.timers.tick(60); },
    key(key: string, flags = {}) { return ic.handleKey({ type: 'keydown', key, ...flags }); },
  };
}

test('delayed SSH echo after scrollback, accept once without executing', t => {
  const f = fixture(t);
  f.input('docker comp');
  f.tick();
  assert.equal(f.key('ArrowRight'), false);
  f.echo('$ docker comp');
  assert.equal(f.ic.isActive(), true);
  for (const key of ['ArrowUp', 'ArrowDown', 'Tab']) assert.equal(f.key(key), false);
  for (const flag of ['altKey', 'ctrlKey', 'shiftKey', 'metaKey', 'isComposing']) {
    assert.equal(f.key('ArrowRight', { [flag]: true }), false);
  }
  assert.equal(f.key('ArrowRight'), true);
  assert.equal(f.key('ArrowRight'), false);
  assert.deepEqual(f.pasted, ['ose up -d']);
});

test('typing invalidates stale suggestions immediately, Esc dismisses only once', t => {
  const f = fixture(t);
  f.input('do'); f.echo('$ do'); f.tick();
  assert.equal(f.ic.isActive(), true);
  f.input('c');
  assert.equal(f.key('ArrowRight'), false);
  f.echo('$ doc'); f.tick();
  assert.equal(f.key('Escape'), true);
  f.echo('$ doc'); f.tick();
  assert.equal(f.key('Escape'), false);
  assert.equal(f.key('ArrowRight'), false);
});

test('navigation, full-screen apps, cursor edits and deleted history prevent acceptance', t => {
  const f = fixture(t);
  f.input('do'); f.echo('$ do it', 4); f.tick();
  assert.equal(f.ic.isActive(), false);
  f.input('\x1b[A'); f.input('do'); f.echo('$ do'); f.tick();
  assert.equal(f.ic.isActive(), false);
  f.input('\r'); f.buf.type = 'alternate'; f.input('do'); f.tick();
  assert.equal(f.ic.isActive(), false);
  f.buf.type = 'normal'; f.input('\r'); f.input('do'); f.tick();
  assert.equal(f.ic.isActive(), true);
  f.scroll();
  assert.equal(f.ic.isActive(), false);
  f.input('c'); f.echo('$ doc'); f.tick();
  f.clearHistory();
  assert.equal(f.key('ArrowRight'), false);
  assert.deepEqual(f.pasted, []);
});

test('xterm scrollback and bracketed paste preserve the next suggestion', async t => {
  const { Terminal } = createRequire(import.meta.url)('@xterm/xterm');
  const term = new Terminal({ cols: 80, rows: 3 });
  // The headless test does not call open(), which normally creates the paste target.
  term._core.textarea = { value: '' };
  const write = (text: string) => new Promise<void>(resolve => term.write(text, resolve));
  const sent: string[] = [];
  term.onData(data => sent.push(data));
  const container = {
    getBoundingClientRect: () => ({ width: 800, height: 60, left: 0, top: 0 }),
    querySelector: () => container, appendChild() {},
  };
  Object.assign(globalThis, { window: globalThis, document: { createElement: () => ({ style: {}, offsetWidth: 40, remove() {} }) } });
  const history = [entry('git status'), entry('git status --short')];
  const ic = new InlineCompletion(term, container, fn => {
    const listener = term.onData(fn);
    return () => listener.dispose();
  }, new CompletionIndex(), prefix => suggestCommand(prefix, '', history, () => null));
  t.after(() => { ic.detach(); term.dispose(); delete globalThis.window; delete globalThis.document; });
  await write('\x1b[?2004hfirst\r\nsecond\r\nthird\r\n$ ');
  assert.ok(term.buffer.active.baseY > 0);
  ic.attach();
  term.input('\x1b[I', true);
  term.input('git ', true);
  await write('git ');
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(ic.handleRightArrow(), true);
  assert.equal(sent.at(-1), '\x1b[200~status\x1b[201~');
  await write('status');
  term.input(' -', true);
  await write(' -');
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(ic.handleRightArrow(), true);
  assert.equal(sent.at(-1), '\x1b[200~-short\x1b[201~');
});
