import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import {
  labelDialog, menuButton, menuDivider, setBusy, uiButton, uiDialog, uiIconButton, uiInput, uiMenu,
} from '../src/ui-controls.ts';

class Element {
  attrs = new Map<string, string>();
  children: Element[] = [];
  disabled = false;
  setAttribute(key: string, value: string) { this.attrs.set(key, value); }
  getAttribute(key: string) { return this.attrs.get(key); }
  focus() { doc.activeElement = this; }
  querySelectorAll(selector: string) {
    assert.match(selector, /:scope > .*:not\(:disabled/);
    return this.children.filter(child => !child.disabled);
  }
}
const doc = { activeElement: null as Element | null, createElement: () => new Element() };
Object.assign(globalThis, { document: doc });

test('actions are non-submit buttons and user labels stay plain text', () => {
  const button = uiButton('ssh-btn', '<b>host</b>');
  assert.equal(button.type, 'button');
  assert.equal(button.textContent, '<b>host</b>');
  assert.equal(button.innerHTML, undefined);
  setBusy(button, true);
  assert.equal(button.disabled, true);
  assert.equal(button.getAttribute('aria-busy'), 'true');
  setBusy(button, false);
  assert.equal(button.disabled, false);
  assert.equal(button.getAttribute('aria-busy'), 'false');
});

test('icon-only buttons, dialogs and password inputs have safe defaults', () => {
  const button = uiIconButton('toolbar-action-btn', '<svg></svg>', '新建连接');
  assert.equal(button.getAttribute('aria-label'), '新建连接');
  assert.equal(button.title, '新建连接');
  const field = uiInput('password');
  assert.equal(field.spellcheck, false);
  assert.equal(field.autocapitalize, 'off');
  const dialog = uiDialog('ai-skills', 'Agent Skills');
  assert.equal(dialog.getAttribute('aria-label'), 'Agent Skills');
  labelDialog(dialog, '确认操作', true);
  assert.equal(dialog.getAttribute('role'), 'alertdialog');
  assert.equal(dialog.getAttribute('aria-label'), '确认操作');
});

test('menu keyboard navigation wraps, skips disabled items and respects IME', () => {
  const menu = uiMenu('home-card-menu');
  const first = menuButton('item', 'Open');
  const last = menuButton('item', 'Delete');
  assert.equal(menu.getAttribute('role'), 'menu');
  assert.equal(first.getAttribute('role'), 'menuitem');
  assert.equal(menuDivider().getAttribute('role'), 'separator');
  Object.assign(menu, { children: [first, menuButton('item', 'Edit', true), last] });
  const key = (key: string, isComposing = false) => menu.onkeydown!({
    key, isComposing, preventDefault() {}, stopPropagation() {},
  } as KeyboardEvent);
  first.focus();
  key('ArrowDown', true);
  assert.equal(doc.activeElement, first);
  key('ArrowDown');
  assert.equal(doc.activeElement, last);
  key('ArrowDown');
  assert.equal(doc.activeElement, first);
  key('ArrowUp');
  assert.equal(doc.activeElement, last);
  key('Home');
  assert.equal(doc.activeElement, first);
  key('End');
  assert.equal(doc.activeElement, last);
});

test('desktop modules use the shared constructors for buttons, inputs and dialogs', () => {
  const src = new URL('../src/', import.meta.url);
  for (const name of readdirSync(src)) {
    if (!name.endsWith('.ts') || name === 'ui-controls.ts') continue;
    assert.doesNotMatch(readFileSync(new URL(name, src), 'utf8'),
      /document\.createElement\(['"](?:button|input|dialog)['"]\)/, name);
  }
});
