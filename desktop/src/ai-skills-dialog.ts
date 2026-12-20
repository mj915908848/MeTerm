import { diagnosisRequest, DIAGNOSIS_LIMIT, redactEvidence } from './ai-diagnosis';
import { getLanguage } from './i18n';
import { isMacPlatform, isWindowsPlatform } from './app-state';
import { examples, expandSkill, loadSkills, MAX_BODY, MAX_NAME, MAX_VALUE, parameters, saveSkills, type Skill } from './ai-skills';
import './styles/ai-skills.css';

export const supportsSkills = isMacPlatform || isWindowsPlatform;

type Destination = { health?: boolean; diagnosis?: () => string; label: string; send: (prompt: string) => boolean };

export function openSkills(destination?: Destination): void {
  if (!supportsSkills || document.querySelector('dialog[open]')) return;
  const zh = getLanguage() === 'zh';
  const text = (cn: string, en: string) => zh ? cn : en;
  const dialog = document.createElement('dialog');
  dialog.className = 'ai-skills';
  const health = !!destination?.health;
  const heading = health ? text('服务器健康分析', 'Server health') : 'Agent Skills';
  dialog.setAttribute('aria-label', heading);
  dialog.addEventListener('keydown', e => e.stopPropagation());
  dialog.onclose = () => dialog.remove();
  const button = (label: string, action: () => void, primary = false) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.onclick = action;
    if (primary) b.className = 'primary';
    return b;
  };
  const header = document.createElement('header');
  const title = document.createElement('strong');
  title.textContent = heading;
  const close = button('×', () => dialog.close());
  close.setAttribute('aria-label', text('关闭', 'Close'));
  header.append(title, close);
  const hint = document.createElement('p');
  hint.textContent = text('模板仅保存在本机。发送的内容会进入 AI 对话并沿用当前权限，请勿填写密钥。',
    'Templates stay on this device. Sent text enters the chat under current permissions. Avoid secrets.');
  const panel = document.createElement('div');
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  hint.hidden = health;
  dialog.append(header, hint, panel, status);
  const errors: Record<string, string> = {
    stale: text('其他窗口已修改模板，请复制草稿后重新打开。', 'Templates changed elsewhere. Copy your draft and reopen.'),
    duplicate: text('名称已存在。', 'That name is taken.'),
    invalid: text('请填写名称和内容。', 'Enter a name and instructions.'),
    parameters: text('最多支持 8 个不同参数。', 'Use up to 8 distinct parameters.'),
    limit: text('最多保存 40 个模板。', 'You can save up to 40 templates.'),
    length: text('展开后内容过长。', 'Expanded instructions are too long.'),
  };
  const failed = (error: unknown) => {
    status.textContent = (error instanceof Error && errors[error.message])
      || text('无法读写模板，请检查本地存储。', 'Cannot access templates. Check local storage.');
  };
  let data: ReturnType<typeof loadSkills>;
  const samples = examples(zh);
  const edit = (skill: Skill, index: number, back: number) => {
    status.textContent = '';
    const name = document.createElement('input');
    name.maxLength = MAX_NAME;
    name.placeholder = text('技能名称', 'Skill name');
    name.setAttribute('aria-label', name.placeholder);
    name.value = skill.name;
    const body = document.createElement('textarea');
    body.rows = 8;
    body.maxLength = MAX_BODY;
    body.value = skill.body;
    body.setAttribute('aria-label', text('操作步骤', 'Instructions'));
    body.placeholder = text('例如，只读检查 {{服务名}} 最近的错误日志。', 'For example, inspect recent errors for {{service}}.');
    const help = document.createElement('small');
    help.textContent = text('用 {{参数名}} 添加必填项，名称可含中英文、数字、下划线和短横线，最多 32 个字符。',
      'Use {{name}} for required inputs. Names allow up to 32 letters, numbers, underscores or hyphens.');
    const actions = document.createElement('footer');
    const save = button(text('保存', 'Save'), () => {
      const items = data.items.slice();
      const pos = index < 0 ? items.length : index;
      items[pos] = { name: name.value, body: body.value };
      try {
        data = saveSkills(items, data.revision);
        view(pos);
      } catch (error) { failed(error); }
    }, true);
    actions.append(button(text('取消', 'Cancel'), () => view(back)), save);
    panel.replaceChildren(name, help, body, actions);
    name.focus();
  };

  function diagnose(back: number, read: () => string) {
    if (!destination) return;
    status.textContent = '';
    const instructions = document.createElement('small');
    instructions.textContent = health ? text(
      '请检查并编辑采样快照。发送后会使用当前对话、已启用的偏好和主机备忘。不会自动附加终端输出或执行命令，检索历史需单独确认。',
      'Review and edit the snapshot. Current chat, enabled preferences and host notes apply. No automatic terminal output or command execution. History lookup requires approval.') : text(
      '可编辑下方故障信息，请手动检查并移除敏感内容。本轮不自动附加终端输出，不执行命令或读写文件。仍使用当前对话、已启用的偏好和主机备忘，历史片段需另行确认。',
      'Review the editable evidence and remove secrets. No automatic terminal output, commands or file access this turn. The current chat, enabled preferences and host notes still apply. History excerpts require separate approval.');
    const evidence = document.createElement('textarea');
    evidence.rows = 6;
    evidence.maxLength = DIAGNOSIS_LIMIT;
    evidence.spellcheck = false;
    evidence.setAttribute('aria-label', health ? heading : text('故障信息', 'Failure evidence'));
    evidence.placeholder = health ? heading : text('请粘贴错误信息。', 'Paste the error here.');
    evidence.value = read();
    if (!evidence.value) instructions.textContent = text('未找到可用的失败命令，请手动粘贴。', 'No tracked failure. Paste an error manually. ') + instructions.textContent;
    const caption = document.createElement('small');
    caption.textContent = text('发送预览', 'Message preview');
    const preview = document.createElement('pre');
    const footer = document.createElement('footer');
    const target = document.createElement('span');
    target.textContent = destination.label;
    const send = button(text('发送诊断', 'Send diagnosis'), () => {
      if (send.disabled) return;
      const prompt = diagnosisRequest(evidence.value, zh, health);
      if (prompt !== preview.textContent) { refresh(); return; }
      if (destination.send(prompt)) dialog.close();
      else status.textContent = text('请核对目标主机、会话、当前任务和待发送附件。', 'Check the host, session, current task and queued attachments.');
    }, true);
    const refresh = () => {
      status.textContent = '';
      send.disabled = !redactEvidence(evidence.value) || evidence.value.length > DIAGNOSIS_LIMIT;
      preview.textContent = send.disabled ? '' : diagnosisRequest(evidence.value, zh, health);
    };
    evidence.oninput = refresh;
    refresh();
    footer.append(target);
    if (!health) footer.append(button(text('返回', 'Back'), () => view(back)));
    footer.append(send);
    panel.replaceChildren(instructions, evidence, caption, preview, footer);
    evidence.focus();
  }

  function view(index: number) {
    status.textContent = '';
    const items = [...data.items, ...samples];
    const skill = items[index];
    const custom = index < data.items.length;
    const select = document.createElement('select');
    select.setAttribute('aria-label', text('选择技能', 'Select skill'));
    for (const [i, item] of items.entries()) {
      const option = document.createElement('option');
      option.textContent = (i < data.items.length ? '' : text('示例 · ', 'Example · ')) + item.name;
      select.append(option);
    }
    select.selectedIndex = index;
    select.onchange = () => view(select.selectedIndex);
    const controls = document.createElement('nav');
    controls.append(select, button(text('新建', 'New'), () => edit({ name: '', body: '' }, -1, index)));
    controls.append(button(custom ? text('编辑', 'Edit') : text('另存为', 'Save as'), () => edit(skill, custom ? index : -1, index)));
    if (custom) {
      let armed = false;
      const remove = button(text('删除', 'Delete'), () => {
        if (!armed) {
          armed = true;
          remove.textContent = text('确认删除', 'Confirm delete');
          return;
        }
        try {
          data = saveSkills(data.items.filter((_, i) => i !== index), data.revision);
          view(0);
        } catch (error) { failed(error); }
      });
      controls.append(remove);
    }
    panel.replaceChildren(controls);
    const read = destination?.diagnosis;
    if (read) panel.append(button(text('故障诊断 · 查看最近失败命令或粘贴报错',
      'Diagnose a failure · Review last failed command or paste error'), () => diagnose(index, read)));
    const preview = document.createElement('pre');
    const values = new Map<string, string>();
    const send = button(text('发送给 Agent', 'Send to Agent'), () => {
      try {
        if (loadSkills().revision !== data.revision) throw new Error('stale');
        const prompt = expandSkill(skill.body, values);
        if (destination?.send(prompt)) dialog.close();
        else status.textContent = text('请检查目标会话、主机、模型配置和待发送附件，等待当前任务结束后重试。',
          'Check the pane, host, model and pending attachments. Wait for the current task to finish.');
      } catch (error) { failed(error); }
    }, true);
    const refresh = () => {
      status.textContent = '';
      try {
        preview.textContent = expandSkill(skill.body, values);
        send.disabled = false;
      } catch (error) {
        preview.textContent = skill.body;
        send.disabled = true;
        if (error instanceof Error && error.message !== 'missing') failed(error);
      }
    };
    if (destination) {
      for (const key of parameters(skill.body)) {
        const label = document.createElement('label');
        label.textContent = key;
        const input = document.createElement('input');
        input.maxLength = MAX_VALUE;
        input.required = true;
        input.autocomplete = 'off';
        input.oninput = () => { values.set(key, input.value); refresh(); };
        label.append(input);
        panel.append(label);
      }
    }
    const caption = document.createElement('small');
    caption.textContent = destination ? text('发送预览', 'Message preview') : text('模板内容', 'Instructions');
    panel.append(caption, preview);
    refresh();
    if (destination) {
      const footer = document.createElement('footer');
      const target = document.createElement('span');
      target.textContent = destination.label;
      footer.append(target, send);
      panel.append(footer);
    }
  }
  try {
    if (health && destination?.diagnosis) diagnose(0, destination.diagnosis);
    else {
      data = loadSkills();
      view(0);
    }
  } catch (error) { failed(error); }
  document.body.append(dialog);
  dialog.showModal();
}
