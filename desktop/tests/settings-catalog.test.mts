import test from 'node:test';
import assert from 'node:assert/strict';
import { preferences, preferenceFor, registerSelect, matchesSetting, searchTerms } from '../src/settings-catalog.ts';
import { SETTINGS_PANEL_KEYS } from '../src/settings-sync.ts';
import { translatedLabels, t } from '../src/i18n.ts';

test('catalog contains only explicitly resettable fields, with distinct controls and cross-window sync', () => {
  const ids = new Set<string>();
  for (const [key, definition] of Object.entries(preferences)) {
    assert.ok(SETTINGS_PANEL_KEYS.has(key), key);
    if ('id' in definition) {
      assert.ok(!ids.has(definition.id), definition.id);
      ids.add(definition.id);
    }
  }
  for (const key of ['aiProviders', 'aiPermissionMode', 'aiPermissionRules', 'aiAgentTrustLevel',
    'searxngPassword', 'searxngUsername', 'searxngUrl', 'commandSnippets', 'windowWidth', 'backgroundImage']) {
    assert.ok(!Object.hasOwn(preferences, key), key);
  }
});

test('cross-language search combines aliases, category and label without changing the UI language', () => {
  for (const lang of ['en', 'zh'] as const) {

    const labels = translatedLabels(lang);
    const before = t('aiHistoryBudget');
    const label = lang === 'en' ? 'Model context window' : '模型上下文窗口';
    assert.ok(labels.get(label)?.includes('Model context window'));
    assert.ok(labels.get(label)?.includes('模型上下文窗口'));
    const index = searchTerms(['AI', labels.get(label), preferences.aiHistoryBudgetTokens.keywords].join(' '));
    for (const query of ['AI 上下文', '模型 window', 'ＡＩ 75%', '自动压缩', 'context-window', 'ctxt']) {
      assert.ok(matchesSetting(index, query), query);
    }
    assert.equal(t('aiHistoryBudget'), before);
    assert.equal(matchesSetting(index, 'AI 文件管理'), false);
    assert.equal(matchesSetting('terminal maintain', 'ai'), false);
  }
});

function inputRow(id: string, type: string) {
  const events: string[] = [];
  const input = { id, type, value: '', checked: false, disabled: true,
    dispatchEvent: (event: Event) => events.push(event.type) };
  const unlimited = { checked: true };
  const row = { querySelector: (s: string) => s === 'input[id]' ? input
    : s === '#ai-iter-unlimited' ? unlimited : null } as unknown as HTMLElement;
  return { pref: preferenceFor(row), events, input, unlimited };
}

test('reset respects inverted file link confirmation and ignores unknown inputs', () => {
  const { pref, input, events } = inputRow('file-link-confirm-toggle', 'checkbox');
  pref!.restore(false);
  assert.equal(input.checked, true);
  assert.deepEqual(events, ['change']);
  assert.equal(inputRow('secret', 'password').pref, undefined);
});

test('temperature uses slider units and resetting unlimited steps enables the slider', () => {
  const temp = inputRow('ai-temp-slider', 'range');
  temp.pref!.restore(0.3);
  assert.equal(temp.input.value, '3');
  assert.deepEqual(temp.events, ['input']);
  const steps = inputRow('ai-iter-slider', 'range');
  steps.pref!.restore(30);
  assert.equal(steps.unlimited.checked, false);
  assert.equal(steps.input.disabled, false);
  assert.equal(steps.input.value, '30');
  assert.deepEqual(steps.events, ['input']);
});

test('select reset calls only the bound control, even with multiple settings panels', () => {
  const writes: string[] = [];
  function panel() {
    const el = {} as HTMLElement;
    const control = { el, value: 'light', onchange() { writes.push(this.value); }, addOption() {} };
    registerSelect('colorScheme', control);
    const row = { querySelector: (s: string) => s === '.settings-select' ? el : null } as unknown as HTMLElement;
    return { pref: preferenceFor(row), control };
  }
  const a = panel(), b = panel();
  a.pref!.restore('darker');
  assert.equal(b.control.value, 'light');
  assert.deepEqual(writes, ['darker']);
});
