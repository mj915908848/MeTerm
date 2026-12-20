import { withControls } from './ui-fixture.mts';
import * as diagnosis from '../src/ai-diagnosis.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as skills from '../src/ai-skills.ts';
import { hostsMatch } from '../src/ai-conversation-host.ts';

function storage() {
  let raw: string | null = null;
  return {
    getItem: () => raw,
    setItem: (_: string, value: string) => { raw = value; },
    removeItem: () => { raw = null; },
  };
}
function local(t: any) {
  const db = storage();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: db });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete (globalThis as any).localStorage;
  });
  return db;
}

test('required slots are unique, Unicode-aware, literal and bounded', () => {
  const template = '{{ 服务名 }} in {{dir_1}}, {{服务名}}';
  assert.deepEqual(skills.parameters(template), ['服务名', 'dir_1']);
  const inputs = new Map([['服务名', '$& {{dir_1}}'], ['dir_1', '/srv/app']]);
  assert.equal(skills.expandSkill(template, inputs), '$& {{dir_1}} in /srv/app, $& {{dir_1}}');
  assert.throws(() => skills.expandSkill(template, new Map()), /missing/);
  assert.throws(() => skills.parameters(Array.from({length: 9}, (_, i) => '{{' + i + '}}').join(' ')), /parameters/);
  assert.throws(() => skills.expandSkill('{{x}}'.repeat(40), new Map([['x', 'a'.repeat(512)]])), /length/);
});

test('create, rename and delete are local, revision checked and reject invalid input', t => {
  const db = local(t);
  const first = skills.saveSkills([{ name: ' Logs ', body: 'review {{service}}' }], null);
  assert.equal(skills.loadSkills().items[0].name, 'Logs');
  assert.throws(() => skills.saveSkills([...first.items, { name: 'logs', body: 'other' }], first.revision), /duplicate/);
  assert.throws(() => skills.saveSkills([{ name: 'x', body: ' ' }], first.revision), /invalid/);
  const second = skills.saveSkills([{ name: 'new', body: 'review' }], first.revision);
  assert.throws(() => skills.saveSkills([], first.revision), /stale/);
  assert.deepEqual(skills.loadSkills(), second);
  assert.equal(skills.saveSkills([], second.revision).revision, null);
  db.setItem(skills.SKILLS_KEY, 'broken');
  assert.throws(() => skills.loadSkills());
  assert.equal(db.getItem(), 'broken');
});

class El {
  children: El[] = []; textContent = ''; disabled = false; selectedIndex = 0;
  value = ''; open = false; onclick?: () => void; oninput?: () => void; onchange?: () => void;
  append(...nodes: El[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: El[]) { this.children = nodes; }
  showModal() { this.open = true; }
  close() { this.open = false; }
  setAttribute() {} addEventListener() {} focus() {}
}

const compile = (source: string) => ts.transpile(withControls(source), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
function dialogFor(windows: boolean, mac: boolean, send?: (text: string) => boolean, read?: () => string, health = false) {
  const body = new El();
  const mod: any = {};
  const deps: Record<string, unknown> = {
    './ai-diagnosis': diagnosis, './i18n': { getLanguage: () => 'en' }, './ai-skills': skills,
    './app-state': { isMacPlatform: mac, isWindowsPlatform: windows }, './styles/ai-skills.css': {},
  };
  const code = readFileSync(new URL('../src/ai-skills-dialog.ts', import.meta.url), 'utf8');
  new Function('exports', 'require', 'document', compile(code))(mod, (name: string) => deps[name],
    { body, createElement: () => new El(), querySelector: () => null });
  mod.openSkills(send ? { label: 'host', send, diagnosis: read, health } : undefined);
  return body.children[0];
}

test('settings creates a template, chat previews values and sends only on click', t => {
  const db = local(t);
  assert.equal(dialogFor(false, false), undefined);
  const panel = dialogFor(false, true).children[2];
  panel.children[0].children[1].onclick!();
  panel.children[0].value = 'Logs';
  panel.children[2].value = 'Review {{service}}';
  panel.children[3].children[1].onclick!();
  assert.equal(skills.loadSkills().items[0].name, 'Logs');
  const sent: string[] = [];
  const dialog = dialogFor(true, false, text => { sent.push(text); return true; });
  const [, field, , preview, footer] = dialog.children[2].children;
  const send = footer.children[1];
  assert.ok(send.disabled);
  field.children[0].value = '<service>';
  field.children[0].oninput!();
  assert.equal(preview.textContent, 'Review <service>');
  assert.equal(send.disabled, false);
  assert.deepEqual(sent, []);
  send.onclick!();
  assert.deepEqual(sent, [preview.textContent]);
  assert.equal(dialog.open, false);
  assert.ok(!db.getItem()!.includes('<service>'));
});

test('a preview never changes the target or consumes attachments or a live turn', () => {
  const source = readFileSync(new URL('../src/ai-capsule-chat-ops.ts', import.meta.url), 'utf8');
  const code = source.slice(source.indexOf('    skills.onclick ='), source.indexOf('    header.appendChild(skills)'));
  let target = { sessionId: 's', host: { kind: 'local' }, paneNumber: 1 };
  const instance = { currentConversationId: 'c', pendingAttachments: [] as string[], pendingImages: [], state: {}, isStreaming: false };
  let preview: any;
  const sent: string[] = [];
  let visible = true;
  const deps = {
    skills: new El(), currentInstance: () => instance, focusedRunTarget: () => target,
    getLanguage: () => 'en', openSkills: (d: unknown) => { preview = d; }, conversationHostLabel: () => 'local',
    panel: { isConnected: true, getClientRects: () => visible ? [{}] : [] }, instance, host: {}, hostsMatch,
    sendToLLMFrom: (_: unknown, prompt: string) => { sent.push(prompt); return true; },
    leaveHeaderHistoryView: () => {},
  };
  new Function(...Object.keys(deps), compile(code))(...Object.values(deps));
  deps.skills.onclick!();
  target = { ...target, sessionId: 'other' };
  assert.equal(preview.send('x'), false);
  target = { ...target, sessionId: 's' };
  instance.currentConversationId = 'other';
  assert.equal(preview.send('x'), false);
  instance.currentConversationId = 'c';
  instance.pendingAttachments.push('file');
  assert.equal(preview.send('x'), false);
  instance.pendingAttachments = [];
  instance.isStreaming = true;
  assert.equal(preview.send('x'), false);
  instance.isStreaming = false;
  visible = false;
  assert.equal(preview.send('x'), false);
  visible = true;
  assert.equal(preview.send('x'), true);
  assert.deepEqual(sent, ['x']);
});

test('templates modified in a different window cannot be sent from an outdated preview', t => {
  local(t);
  const initial = skills.saveSkills([{ name: 'Review', body: 'old' }], null);
  const dialog = dialogFor(false, true, () => { throw new Error('should not send'); });
  skills.saveSkills([{ name: 'Review', body: 'new' }], initial.revision);
  dialog.children[2].children.at(-1)!.children[1].onclick!();
  assert.equal(dialog.open, true);
  assert.match(dialog.children[3].textContent, /changed elsewhere/);
});

test('diagnosis only reads on demand and sends the exact reviewed preview', t => {
  local(t);
  let reads = 0;
  const sent: string[] = [];
  const dialog = dialogFor(true, false, text => { sent.push(text); return true; }, () => { reads++; return 'old log'; });
  const panel = dialog.children[2];
  assert.equal(reads, 0);
  panel.children[1].onclick!();
  assert.equal(reads, 1);
  const [, evidence, , preview, footer] = panel.children;
  assert.equal(evidence.value, 'old log');
  evidence.value = 'manual log\npassword=abcxyz';
  evidence.oninput!();
  assert.match(preview.textContent, /manual log/);
  assert.doesNotMatch(preview.textContent, /old log|abcxyz/);
  assert.deepEqual(sent, []);
  footer.children[2].onclick!();
  assert.deepEqual(sent, [preview.textContent]);
  assert.ok(sent[0].startsWith(diagnosis.DIAGNOSIS));
});

test('server health starts in review mode and sends only the edited diagnosis', t => {
  local(t);
  const sent: string[] = [];
  const dialog = dialogFor(false, true, text => { sent.push(text); return true; }, () => 'CPU 10', true);
  const [, evidence, , preview, footer] = dialog.children[2].children;
  assert.equal(evidence.value, 'CPU 10');
  evidence.value = 'CPU 20';
  evidence.oninput!();
  assert.deepEqual(sent, []);
  footer.children.at(-1)!.onclick!();
  assert.deepEqual(sent, [preview.textContent]);
  assert.ok(sent[0].startsWith(diagnosis.DIAGNOSIS));
  assert.match(sent[0], /server snapshot/);
  assert.match(sent[0], /CPU 20/);
  assert.doesNotMatch(sent[0], /CPU 10/);
});
