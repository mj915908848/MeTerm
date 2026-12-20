import { withControls } from './ui-fixture.mts';
import * as symbols from '../src/icons.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/ssh.ts', import.meta.url), 'utf8');
const js = ts.transpile(withControls(source.slice(source.indexOf('function finishSSHSave('), source.indexOf('type SSHConnectHandler')).replace('export function', 'function') + source.slice(source.indexOf('function createConnectionForm('),
  source.indexOf('export function createEmbeddedSSHForm'))), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS });

function editor(desktop = true, embedded = false) {
  const nodes: any[] = [];
  const calls: string[] = [];
  const state = { submitted: null as any, fail: false, tested: async () => ({ ok: true }) };
  const document = {
    dispatchEvent() {},
    createElement(tag: string) {
      const el = {
        tag, value: '', className: '', style: {}, dataset: {}, isConnected: true,
        classList: { toggle() {} }, events: {} as Record<string, Function>,
        append() {}, appendChild() {}, setAttribute() {}, removeAttribute() {},
        remove() {}, closest() { return null; }, scrollIntoView() {},
        addEventListener(key: string, fn: Function) { this.events[key] = fn; },
        focus() { calls.push('focus:' + (this as any).id); },
      };
      nodes.push(el);
      return el;
    },
  };
  const deps = {
    uiIcon: symbols.icon,
    document, supportsConnectionWorkflow: desktop, t: (key: string) => key,
    loadGroupOrder: () => ['dev'], getConnectionGroup: () => '', sshKey: String,
    setConnectionGroup() {}, removeConnectionGroup() {}, refreshKeyHints() {},
    require: () => ({ testSSHConnectionForConfig: () => state.tested() }),
    addConnection: async () => {
      calls.push('write');
      if (state.fail) throw Error('save failed');
    },
  };
  const create = new Function(...Object.keys(deps), js + '\nreturn createConnectionForm;')(...Object.values(deps));
  const form = create({ name: 'web', host: 'server', username: 'admin' },
    (config: any, options: any) => { state.submitted = { config, options }; calls.push('connect'); }, () => calls.push('saved'), { embedded });
  const field = (id: string) => nodes.find(el => el.id === (embedded ? 'ssh-inline-' : 'ssh-') + id);
  const button = (key: string) => nodes.find(el => el.textContent === 'ssh' + key);
  return { nodes, calls, state, form, field, button };
}

test('editor exposes authentication and switches the credential input only on supported desktops', () => {
  const { field } = editor();
  const method = field('authMethod');
  assert.equal(method.style.display, '');
  method.value = 'key';
  method.events.change();
  assert.equal(field('password').style.display, 'none');
  assert.equal(field('privateKey').style.display, '');
  assert.equal(editor(false).field('authMethod').style.display, 'none');
});

test('all actions reject malformed ports and focus invalid proxy fields inside closed details', async () => {
  const { calls, button, field, nodes } = editor();
  for (const action of ['TestConnection', 'SaveConnection', 'ConnectBtn', 'ConnectAndSave']) {
    for (const value of ['0', '65536', '22abc', '']) {
      field('port').value = value;
      await button(action).onclick();
      assert.deepEqual(calls.splice(0), ['focus:ssh-port']);
    }
  }
  field('port').value = '22';
  field('proxy-type').value = 'http';
  await button('SaveConnection').onclick();
  assert.ok(nodes.find(el => el.tag === 'details').open);
  field('proxy-host').value = 'proxy';
  await button('SaveConnection').onclick();
  assert.deepEqual(calls, ['focus:ssh-proxy-host', 'focus:ssh-proxy-port']);
});

test('unsaved group, proxy and key source changes survive failed writes', async () => {
  const { form, calls, nodes, field, button, state } = editor();
  assert.equal(form.__isDirty(), false);
  nodes.find(el => el.className.includes('ssh-group-select')).value = 'dev';
  assert.ok(form.__isDirty());
  state.fail = true;
  await button('SaveConnection').onclick();
  assert.ok(form.__isDirty());
  state.fail = false;
  await button('SaveConnection').onclick();
  assert.deepEqual(calls, ['write', 'write', 'saved']);
  assert.equal(form.__isDirty(), false);
  field('proxy-type').value = 'http';
  assert.ok(form.__isDirty());
  field('proxy-type').value = '';
  field('use-desktop-key-ladder').checked = true;
  assert.ok(form.__isDirty());
});

test('connect-and-save passes the submitted target to login without a preliminary write', async () => {
  const { field, button, calls, state } = editor();
  const submit = button('ConnectAndSave');
  const pending = submit.onclick();
  field('host').value = 'other';
  await pending;
  assert.deepEqual(calls, ['connect']);
  assert.equal(state.submitted.config.host, 'server');
  assert.equal(typeof state.submitted.options.onSaved, 'function');
  assert.equal(submit.disabled, false);
  await button('ConnectBtn').onclick();
  assert.equal(state.submitted.config.host, 'other');
  assert.equal(state.submitted.options, undefined);
  assert.deepEqual(calls, ['connect', 'connect']);
});

test('delayed login cannot clear a newer inline draft', async () => {
  const { field, button, calls, state, form } = editor(true, true);
  field('host').value = 'submitted';
  await button('ConnectAndSave').onclick();
  field('host').value = 'new-draft';
  state.submitted.options.onSaved(state.submitted.config);
  assert.equal(form.__isDirty(), true);
  assert.deepEqual(calls, ['connect']);
  await button('ConnectAndSave').onclick();
  state.submitted.options.onSaved(state.submitted.config);
  assert.equal(form.__isDirty(), false);
  assert.deepEqual(calls, ['connect', 'connect', 'saved']);
});

test('inline and modal editors keep separate labels and mask the password after switching methods', () => {
  const modal = editor();
  const inline = editor(true, true);
  const ids = new Set(modal.nodes.map(n => n.id).filter(Boolean));
  for (const node of inline.nodes) if (node.id) assert.ok(!ids.has(node.id));
  for (const { nodes, field } of [modal, inline]) {
    const toggle = nodes.find(n => n.className === 'ssh-pwd-toggle');
    toggle.events.click();
    assert.equal(field('password').type, 'text');
    const method = field('authMethod');
    method.value = 'key';
    method.events.change();
    assert.equal(field('cred-label').htmlFor, field('privateKey').id);
    method.value = 'password';
    method.events.change();
    assert.equal(field('cred-label').htmlFor, field('password').id);
    assert.equal(field('password').type, 'password');
  }
});

test('proxy summary follows the selected route without exposing the host or credentials', () => {
  const { nodes, field } = editor();
  const route = nodes.find(n => n.className === 'ssh-proxy-route');
  const type = field('proxy-type');
  assert.equal(route.textContent, 'sshProxyNone');
  type.value = 'socks5';
  type.selectedOptions = [{ textContent: 'SOCKS5' }];
  type.events.change();
  assert.equal(route.textContent, 'SOCKS5');
});
