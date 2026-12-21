import { bindComposerMenu } from './ai-composer-menu';
import { uiButton } from './ui-controls';
import { icon } from './icons';
// ─── AI Capsule: Model Selector UI ─────────────────────────
// Pure DOM builders for the AI Bar model dropdown and label.
// Extracted from ai-capsule.ts to keep the manager class lean.

import { t } from './i18n';
import { loadSettings, updateSettings } from './themes';
import { escapeHtml } from './status-bar';
import { resolveActiveModel, resolveModel } from './ai-provider';

export function updateModelLabel(label: HTMLSpanElement, settings = loadSettings()): void {
  const resolved = resolveActiveModel(settings.aiProviders, settings.aiActiveModel);
  if (settings.aiActiveModel === 'auto') {
    label.textContent = t('aiModelAuto');
    label.title = resolved ? `${t('aiModelAuto')} → ${resolved.entry.label}: ${resolved.model}` : t('aiModelAuto');
  } else if (resolved) {
    label.textContent = resolved.model;
    label.title = `${resolved.entry.label} · ${resolved.model}`;
  } else {
    label.textContent = t('aiModelAuto');
    label.title = t('aiModelNone');
  }
}

export function createModelSelector(position: 'bar' | 'side', open?: (list: HTMLDivElement) => void,
  close?: (list: HTMLDivElement) => void): HTMLDivElement {
  const base = 'ai-' + position + '-model-';
  const root = document.createElement('div');
  root.className = base + 'select';
  const trigger = uiButton('ai-model-trigger');
  const label = document.createElement('span');
  label.className = base + 'label';
  updateModelLabel(label);
  const arrow = document.createElement('span');
  arrow.className = base + 'arrow';
  arrow.innerHTML = icon('chevronDown', 12);
  trigger.append(label, arrow);
  const list = document.createElement('div');
  list.className = base + 'dropdown styled-scrollbar';
  root.append(trigger, list);
  bindComposerMenu(root, trigger, list, dismiss => buildModelDropdown(list, dismiss),
    () => open?.(list), () => close?.(list));
  return root;
}

function buildModelDropdown(dropdown: HTMLDivElement, closeDropdown: () => void): void {
  const settings = loadSettings();
  function select(aiActiveModel: string) {
    const updated = updateSettings({ aiActiveModel });
    document.querySelectorAll<HTMLSpanElement>('.ai-side-model-label, .ai-bar-model-label')
      .forEach(label => updateModelLabel(label, updated));
    closeDropdown();
  }

  // Auto option
  const autoOption = uiButton();
  autoOption.className = 'ai-bar-model-option';
  if (settings.aiActiveModel === 'auto') autoOption.classList.add('active');
  autoOption.innerHTML = `<span class="ai-model-opt-name">${t('aiModelAuto')}</span><span class="ai-model-opt-desc">${t('aiModelAutoDesc')}</span>`;
  autoOption.addEventListener('click', (e) => {
    e.stopPropagation();
    select('auto');
  });
  dropdown.appendChild(autoOption);

  // Models grouped by provider
  for (const provider of settings.aiProviders) {
    // Skip providers with no API key and no enabled models
    if (!provider.hasApiKey && provider.enabledModels.length === 0) continue;

    const models = provider.enabledModels.length > 0
      ? provider.enabledModels
      : [resolveModel(provider.type, 'auto')];  // fallback to default model

    // Provider group header
    const sep = document.createElement('div');
    sep.className = 'ai-bar-model-separator';
    dropdown.appendChild(sep);

    const groupHeader = document.createElement('div');
    groupHeader.className = 'ai-bar-model-group-header';
    groupHeader.textContent = provider.label;
    dropdown.appendChild(groupHeader);

    // Model options
    for (const model of models) {
      const modelKey = `${provider.id}:${model}`;
      const option = uiButton();
      option.className = 'ai-bar-model-option';
      if (settings.aiActiveModel === modelKey) option.classList.add('active');
      option.innerHTML = `<span class="ai-model-opt-name">${escapeHtml(model)}</span>`;
      option.addEventListener('click', (e) => {
        e.stopPropagation();
        select(modelKey);
      });
      dropdown.appendChild(option);
    }
  }
}
