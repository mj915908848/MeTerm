import { icon } from './icons';
import { classifyError } from './ai-agent-errors';
import { getLanguage, t } from './i18n';
import { loadSavedConnections, showSSHModal } from './ssh';
import { failures, retryConfig, failedTarget, sshEndpoint } from './ssh-failure';
import { TabManager, type Tab } from './tabs';
import { isVisibleTab } from './session-manager';
import { StatusBar } from './status-bar';
import { loadSettings } from './themes';
import { createProvider, resolveActiveModel } from './ai-provider';

export function renderSSHFailure(tab: Tab, panel: HTMLElement): boolean {
  const failure = failures.get(tab);
  if (!failure) return false;
  const zh = getLanguage() === 'zh';
  const tr = (cn: string, en: string) => zh ? cn : en;
  const root = document.createElement('div');
  root.id = 'ssh-connecting-placeholder';
  root.className = 'ssh-connecting-placeholder ssh-failure';
  const card = document.createElement('section');
  const title = document.createElement('h2');
  title.innerHTML = icon('unplug', 20);
  title.append(t('sshFailed'));
  const address = document.createElement('div');
  address.className = 'ssh-failure-address';
  const refresh = () => {
    address.textContent = sshEndpoint(failure.target);
  };
  refresh();
  const reason = document.createElement('p');
  reason.textContent = failure.reason;
  reason.setAttribute('role', 'alert');
  const actions = document.createElement('div');
  actions.className = 'ssh-failure-actions';
  const current = () => root.isConnected && failures.get(tab) === failure && isVisibleTab(tab.id);
  function action(label: string, click: () => void, primary = false) {
    const button = document.createElement('button');
    button.className = 'ssh-btn ' + (primary ? 'ssh-btn-primary' : 'ssh-btn-secondary');
    button.type = 'button';
    button.innerHTML = icon(primary ? 'refreshCw' : 'pencil', 14);
    const text = document.createElement('span');
    text.textContent = label;
    button.append(text);
    button.onclick = () => { if (current()) click(); };
    actions.append(button);
    return { button, text, label };
  }
  const edit = () => {
    const config = retryConfig(failure, loadSavedConnections());
    showSSHModal(config ?? { ...failure.target, name: '', serverConnectionId: undefined }, saved => {
      if (failures.get(tab) !== failure) return;
      failure.target = failedTarget(saved);
      refresh();
      tab.title = (saved.name || saved.host) + ' (SSH)';
      TabManager.notify();
    }, async (saved, options) => {
      const { handleSSHConnect } = await import('./ssh-handler');
      if (current()) await handleSSHConnect(saved, tab, options);
    });
  };
  const retry = action(tr('重新连接', 'Retry'), async () => {
    const config = retryConfig(failure, loadSavedConnections());
    if (!config) {
      reason.textContent = tr('原连接未保存或已更改，请核对地址后重新填写凭据。', 'The saved target changed or is missing. Review the address and credentials.');
      edit();
      return;
    }
    retry.button.disabled = true;
    retry.button.setAttribute('aria-busy', 'true');
    retry.text.textContent = t('reconnecting');
    try {
      const { handleSSHConnect } = await import('./ssh-handler');
      if (current()) await handleSSHConnect(config, tab);
    } finally {
      retry.button.disabled = false;
      retry.button.setAttribute('aria-busy', 'false');
      retry.text.textContent = retry.label;
    }
  }, true);
  action(tr('编辑连接', 'Edit connection'), edit);
  card.append(title, address, reason);
  if (failure.recoveryHint) {
    const hint = document.createElement('p');
    hint.className = 'ssh-recovery-hint';
    hint.textContent = failure.recoveryHint;
    card.append(hint);
  }
  card.append(actions);

  // Keep the local error and the model preview visually separate.
  function disclosure(label: string, symbol: 'fileText' | 'ai') {
    const section = document.createElement('details');
    section.name = 'ssh-failure-information';
    const summary = document.createElement('summary');
    summary.innerHTML = icon(symbol, 15);
    summary.append(label);
    section.append(summary);
    card.append(section);
    return section;
  }
  if (failure.details) {
    const details = disclosure(tr('错误详情', 'Error details'), 'fileText');
    const error = document.createElement('pre');
    error.textContent = failure.details;
    details.append(error);
  }
  const diagnosis = disclosure(tr('AI 诊断', 'AI diagnosis'), 'ai');
  diagnosis.className = 'ssh-diagnosis';
  root.append(card);
  panel.append(root);
  StatusBar.setError(failure.reason);

  // This tab has no live Agent target. Invoke the model without terminal
  // context, history or tools. Only the fixed classification is sent.
  const preview = document.createElement('p');
  const prompt = tr('请分析 SSH 连接故障并给出简短排查建议。', 'Explain this SSH failure and suggest brief troubleshooting steps. ') + failure.reason;
  preview.textContent = tr('仅发送以下内容给当前模型', 'Only this text will be sent to the selected model');
  const evidence = document.createElement('pre');
  evidence.textContent = prompt;
  const send = document.createElement('button');
  send.type = 'button';
  send.className = 'ssh-btn ssh-btn-secondary';
  send.textContent = tr('确认发送', 'Send');
  const answer = document.createElement('pre');
  answer.setAttribute('role', 'status');
  diagnosis.append(preview, evidence, send, answer);
  send.onclick = () => {
    if (!current() || !diagnosis.open || send.disabled) return;
    const s = loadSettings();
    const model = resolveActiveModel(s.aiProviders, s.aiActiveModel);
    if (!model) { answer.textContent = tr('请先配置 AI 模型。', 'Configure an AI model first.'); return; }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 60000);
    const observer = new MutationObserver(() => { if (!root.isConnected) ctl.abort(); });
    observer.observe(panel, { childList: true });
    let settled = false;
    const finish = (text: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      observer.disconnect();
      answer.textContent = text;
      send.disabled = false;
    };
    const fail = (err: unknown) => {
      const { category, statusCode } = classifyError(err instanceof Error ? err : new Error(String(err)));
      if (ctl.signal.aborted) return finish(tr('诊断超时，请检查模型服务的连通性。', 'Diagnosis timed out. Check the model service.'));
      if (category === 'auth') return finish(tr('模型认证失败，请检查 API 密钥和权限。', 'Check the model API key and permissions.'));
      if (category === 'network') return finish(tr('无法连接模型服务，请检查服务地址和网络。', 'Check the model endpoint and network.'));
      if (category === 'rate_limit') return finish(tr('模型请求受限，请稍后重试。', 'Model rate limit reached. Try again later.'));
      if (statusCode) return finish(tr('模型服务返回 HTTP ', 'Model service returned HTTP ') + statusCode);
      finish(tr('未收到诊断结果，请在设置中测试当前模型。', 'No diagnosis received. Test the selected model in Settings.'));
    };
    ctl.signal.addEventListener('abort', fail, { once: true });
    send.disabled = true;
    answer.textContent = tr('分析中…', 'Analyzing…');
    try {
      const provider = createProvider({
        providerId: model.entry.id, type: model.entry.type, hasApiKey: model.entry.hasApiKey,
        baseUrl: model.entry.baseUrl, model: model.model, temperature: s.aiTemperature,
        maxTokens: Math.min(s.aiMaxTokens, 1500), enableThinking: false,
      });
      provider.chat([{ role: 'user', content: prompt }], {
        onToken() {}, onComplete: text => text.trim() ? finish(text) : fail('empty'), onError: fail,
      }, ctl.signal);
    } catch (error) { fail(error); }
  };
  return true;
}
