import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { bindComposerMenu, dismissComposerMenu } from '../src/ai-composer-menu.ts';

function menu() {
  const root = Object.assign(new EventTarget(), {
    classList: { add() {}, remove() {} },
    contains(node: unknown) { return node === root; },
  });
  let expanded = '', builds = 0, clears = 0;
  const trigger = Object.assign(new EventTarget(), {
    setAttribute(key: string, value: string) {
      if (key === 'aria-expanded') expanded = value;
    },
  });
  const list = {
    style: { display: '' }, contains: () => false, querySelector: () => null,
    replaceChildren() { clears++; },
  };
  bindComposerMenu(root as unknown as HTMLElement, trigger as unknown as HTMLButtonElement,
    list as unknown as HTMLElement, () => { builds++; });
  return {
    root: root as unknown as HTMLElement,
    click: () => trigger.dispatchEvent(new Event('click')),
    state: () => [expanded, builds, clears],
  };
}

function setup(t: test.TestContext) {
  const doc = new EventTarget();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.assign(globalThis, { document: doc });
  t.after(() => {
    dismissComposerMenu();
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  return doc;
}

test('composer builds only on open and never retains listeners between uses', t => {
  const doc = setup(t);
  const m = menu();
  assert.deepEqual(m.state(), ['false', 0, 0]);
  for (let i = 1; i <= 30; i++) {
    m.click();
    assert.deepEqual(m.state(), ['true', i, i - 1]);
    if (i % 3 === 0) m.click();
    else if (i % 3 === 1) doc.dispatchEvent(new Event('click'));
    else doc.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
    assert.deepEqual(m.state(), ['false', i, i]);
    for (const type of ['click', 'focusin', 'keydown']) {
      assert.equal(getEventListeners(doc, type).length, 0);
    }
  }
});

test('opening a second menu releases the first and teardown respects ownership', t => {
  const doc = setup(t);
  const a = menu(), b = menu();
  a.click();
  b.click();
  assert.deepEqual(a.state(), ['false', 1, 1]);
  dismissComposerMenu(a.root);
  assert.deepEqual(b.state(), ['true', 1, 0]);
  assert.equal(getEventListeners(doc, 'click').length, 1);
  dismissComposerMenu(b.root);
  assert.deepEqual(b.state(), ['false', 1, 1]);
  assert.equal(getEventListeners(doc, 'click').length, 0);
});
