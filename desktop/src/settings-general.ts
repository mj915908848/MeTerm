import { uiButton } from './ui-controls';
import { registerSelect } from './settings-catalog';
import { swatches } from './settings-swatches';
import { AppSettings, AccentColor, ColorScheme, getEffectiveTheme, getThemesForType, loadSettings, type ThemeType } from './themes';
import { getAvailableLanguages, t, setLanguage } from './i18n';
import { invoke } from '@tauri-apps/api/core';
import { getFontFamily, FONT_REGISTRY, UI_FONT_EXTRAS, getFontDef, getAvailableCJKFonts } from './fonts';
import { isMacPlatform } from './app-state';
import { open } from '@tauri-apps/plugin-dialog';
import { readTextFile } from '@tauri-apps/plugin-fs';
import { exportConnectionsToFile, formatSSHExportResult, importConnectionsFromJSON } from './ssh';
import { createSettingsSelect } from './custom-select';
import { escapeHtml } from './status-bar';
import { advancedRows, createGroup, createPage, rangeRow, switchRow, SETTINGS_ICONS, type SettingsPage } from './settings-layout';
import { createCommandAssistRows } from './settings-command-assist';
import { createTerminalInputRows } from './settings-terminal-input';
import { createSnippetRows } from './settings-snippets';
import { createOpenSshImportButton } from './settings-ssh-config';
// emit removed — palette now syncs through update() → saveSettings → settings-changed

/**
 * Build every non-AI settings page. Each control is created once below with
 * its handlers; the end of this function only decides where the rows go.
 */
export function createGeneralPages(
  current: AppSettings,
  update: (patch: Partial<AppSettings>) => void,
  onLanguageChange: () => void,
): SettingsPage[] {

  /** Put a line of explanation under a row's name. */
  const hint = <T extends HTMLElement | null>(row: T, text: string): T => {
    const target = row?.querySelector('.settings-switch-text') ?? row?.querySelector('label');
    if (target) {
      const small = document.createElement('small');
      small.className = 'settings-row-hint';
      small.textContent = text;
      target.appendChild(small);
    }
    return row;
  };
  const show = (row: HTMLElement | null, on: boolean) => { if (row) row.style.display = on ? '' : 'none'; };

  // --- Language + Color Scheme ---
  const langSection = document.createElement('div');
  langSection.className = 'settings-section';
  langSection.innerHTML = `<label>${t('language')}</label>`;
  const langSelect = createSettingsSelect(
    getAvailableLanguages().map((lang) => ({ value: lang.value, label: lang.label, selected: lang.value === current.language })),
  );
  langSection.appendChild(langSelect.el);
  langSelect.onchange = () => {
    const language = langSelect.value as 'en' | 'zh';
    setLanguage(language);
    update({ language });
    onLanguageChange();
  };

  const colorSchemeSection = document.createElement('div');
  colorSchemeSection.className = 'settings-section';
  colorSchemeSection.innerHTML = `<label>${t('colorScheme')}</label>`;
  const colorSchemeSelect = swatches('scheme', [
    { value: 'auto', label: t('colorSchemeAuto'), selected: current.colorScheme === 'auto' },
    { value: 'dark', label: t('colorSchemeDark'), selected: current.colorScheme === 'dark' },
    { value: 'darker', label: t('colorSchemeDarker'), selected: current.colorScheme === 'darker' },
    { value: 'navy', label: t('colorSchemeNavy'), selected: current.colorScheme === 'navy' },
    { value: 'light', label: t('colorSchemeLight'), selected: current.colorScheme === 'light' },
  ]);
  colorSchemeSection.appendChild(colorSchemeSelect.el);
  const accentSection = document.createElement('div');
  accentSection.className = 'settings-section';
  const label = document.createElement('label');
  label.textContent = t('accentLabel');
  const accents = swatches('accent', [
    ['mint', t('accentMint')], ['blue', t('accentBlue')], ['violet', t('accentViolet')],
    ['pink', t('accentPink')], ['orange', t('accentOrange')], ['gold', t('accentGold')],
  ].map(([value, label]) => ({ value, label, selected: current.accentColor === value })));
  accentSection.append(label, accents.el);
  registerSelect('accentColor', accents);
  accents.onchange = () => update({ accentColor: accents.value as AccentColor });

  // --- Terminal Theme: one per appearance, so switching appearance never
  // overwrites the other choice. ---
  const terminalThemeRow = (key: 'terminalThemeDark' | 'terminalThemeLight', type: ThemeType, label: string, hintText: string) => {
    const section = document.createElement('div');
    section.className = 'settings-section';
    const lbl = document.createElement('label');
    lbl.textContent = label;
    section.appendChild(lbl);
    const select = createSettingsSelect(
      getThemesForType(type).map(([k, theme]) => ({ value: k, label: theme.name, selected: k === current[key] })),
    );
    section.appendChild(select.el);
    registerSelect(key, select);
    select.onchange = () => {
      const patch: Partial<AppSettings> = { [key]: select.value };
      update({ ...patch, theme: getEffectiveTheme({ ...loadSettings(), ...patch }) });
    };
    return hint(section, hintText);
  };
  const darkThemeSection = terminalThemeRow('terminalThemeDark', 'dark', t('terminalThemeDark'), t('terminalThemeDarkHint'));
  const lightThemeSection = terminalThemeRow('terminalThemeLight', 'light', t('terminalThemeLight'), t('terminalThemeLightHint'));

  registerSelect('colorScheme', colorSchemeSelect);
  colorSchemeSelect.onchange = () => {
    update({ colorScheme: colorSchemeSelect.value as ColorScheme });
  };

  // --- Background Image ---
  const bgImageSection = document.createElement('div');
  bgImageSection.className = 'settings-section';
  const bgFileName = current.backgroundImage ? current.backgroundImage.split(/[/\\]/).pop() || '' : '';
  bgImageSection.innerHTML = `
    <label>${t('backgroundImage')}</label>
    <div class="settings-btn-row">
      <button class="settings-select" id="bg-image-select" style="text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(bgFileName || t('backgroundImageSelect'))}</button>
      <button class="settings-select" id="bg-image-clear" style="width:auto;flex:none">${t('backgroundImageClear')}</button>
    </div>
  `;
  const bgSelectBtn = bgImageSection.querySelector('#bg-image-select') as HTMLButtonElement;
  const bgClearBtn = bgImageSection.querySelector('#bg-image-clear') as HTMLButtonElement;
  bgClearBtn.hidden = !current.backgroundImage;
  bgSelectBtn.onclick = async () => {
    const file = await open({
      multiple: false,
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }],
    });
    if (file) {
      const sourcePath = typeof file === 'string' ? file : file;
      try {
        // Copy image to app internal directory, delete old one if exists
        const internalPath: string = await invoke('copy_background_image', {
          sourcePath: sourcePath as string,
          oldPath: current.backgroundImage || null,
        });
        bgSelectBtn.textContent = (sourcePath as string).split(/[/\\]/).pop() || t('backgroundImageSelect');
        current.backgroundImage = internalPath;
        update({ backgroundImage: internalPath });
        bgClearBtn.hidden = false;
        show(bgStrengthSection, true);
      } catch (e) {
        console.error('Failed to copy background image:', e);
      }
    }
  };
  bgClearBtn.onclick = async () => {
    // Delete the stored background image file
    if (current.backgroundImage) {
      try {
        await invoke('delete_background_image', { path: current.backgroundImage });
      } catch (e) {
        console.error('Failed to delete background image:', e);
      }
    }
    bgSelectBtn.textContent = t('backgroundImageSelect');
    bgClearBtn.hidden = true;
    current.backgroundImage = '';
    update({ backgroundImage: '' });
    show(bgStrengthSection, false);
  };
  hint(bgImageSection, t('backgroundImageHint'));

  // --- Background Image Strength (only with an image) ---
  const percent = (value: number) => value + '%';
  const pixels = (value: number) => value + 'px';
  const bgStrengthSection = rangeRow(t('backgroundImageStrength'), 'bg-strength-slider', 20, 100, 1,
    current.backgroundImageStrength, percent, backgroundImageStrength => update({ backgroundImageStrength }));
  bgStrengthSection.classList.add('settings-row-sub');
  show(bgStrengthSection, !!current.backgroundImage);
  const opacitySection = rangeRow(t('opacity'), 'opacity-slider', 20, 100, 1,
    current.opacity, percent, opacity => update({ opacity }), t('opacityHint'));
  const aiBarOpacitySection = rangeRow(t('aiBarOpacity'), 'ai-bar-opacity-slider', 20, 100, 1,
    current.aiBarOpacity, percent, aiBarOpacity => update({ aiBarOpacity }), t('aiBarOpacityHint'));
  const vibrancySection = switchRow('vibrancy-toggle', t('enableVibrancy'), current.enableVibrancy,
    enableVibrancy => update({ enableVibrancy }), t('vibrancyHint'));

  const fontSection = rangeRow(t('fontSize'), 'font-slider', 10, 24, 1,
    current.fontSize, pixels, fontSize => update({ fontSize }), t('fontSizeHint'));
  const fontSlider = fontSection.querySelector('input')!;

  // --- Font Family ---
  const fontFamilySection = document.createElement('div');
  fontFamilySection.className = 'settings-section';
  fontFamilySection.innerHTML = `<label>${t('fontFamily')}</label>`;
  const fontFamilySelect = createSettingsSelect(
    FONT_REGISTRY
      .filter((f) => !f.isSystem || isMacPlatform) // system fonts only on macOS
      .map((f) => ({ value: f.key, label: f.displayName, selected: f.key === current.fontFamily })),
  );
  fontFamilySection.appendChild(fontFamilySelect.el);
  const sample = document.createElement('pre');
  sample.className = 'terminal-font-sample';
  sample.innerHTML = '<b>ops@web-01</b>:<span>~</span>$ pwd\n/home/ops';
  const previewFont = () => {
    sample.style.fontSize = fontSlider.value + 'px';
    sample.style.fontFamily = getFontFamily(fontFamilySelect.value, current.enableNerdFont);
  };
  fontSlider.addEventListener('input', previewFont);
  previewFont();
  registerSelect('fontFamily', fontFamilySelect);
  fontFamilySelect.onchange = () => {
    previewFont();
    current.fontFamily = fontFamilySelect.value;
    updateFontToggles();
    update({ fontFamily: fontFamilySelect.value });
  };

  // --- UI Font (interface font — independent of the terminal font) ---
  const uiFontSection = document.createElement('div');
  uiFontSection.className = 'settings-section';
  uiFontSection.innerHTML = `<label>${t('uiFontFamily')}</label>`;
  const uiFontSelect = createSettingsSelect([
    ...UI_FONT_EXTRAS.map((f) => ({ value: f.key, label: f.displayName, selected: f.key === current.uiFontFamily })),
    ...FONT_REGISTRY
      .filter((f) => !f.isSystem || isMacPlatform)
      .map((f) => ({ value: f.key, label: f.displayName, selected: f.key === current.uiFontFamily })),
  ]);
  uiFontSection.appendChild(uiFontSelect.el);
  registerSelect('uiFontFamily', uiFontSelect);
  uiFontSelect.onchange = () => {
    current.uiFontFamily = uiFontSelect.value;
    update({ uiFontFamily: uiFontSelect.value });
  };
  hint(uiFontSection, t('uiFontHint'));

  // --- CJK Font Family ---
  const cjkFontSection = document.createElement('div');
  cjkFontSection.className = 'settings-section';
  cjkFontSection.innerHTML = `<label>${t('cjkFontFamily')}</label>`;
  const availableCJKFonts = getAvailableCJKFonts();
  const cjkOptions = [
    { value: '', label: t('cjkFontAuto'), selected: !current.cjkFontFamily },
    ...availableCJKFonts.map((f) => ({
      value: f.key,
      label: f.displayName,
      selected: f.key === current.cjkFontFamily,
    })),
  ];
  const cjkFontSelect = createSettingsSelect(cjkOptions);
  cjkFontSection.appendChild(cjkFontSelect.el);
  registerSelect('cjkFontFamily', cjkFontSelect);
  cjkFontSelect.onchange = () => {
    update({ cjkFontFamily: cjkFontSelect.value });
  };
  hint(cjkFontSection, t('cjkFontHint'));

  // --- Font Weight ---
  const fontWeightSection = document.createElement('div');
  fontWeightSection.className = 'settings-section';
  fontWeightSection.innerHTML = `<label>${t('fontWeight')}</label>`;
  const curWeight = current.fontWeight || 400;
  const fontWeightSelect = createSettingsSelect([
    { value: '100', label: 'Thin (100)', selected: curWeight === 100 },
    { value: '200', label: 'Extra Light (200)', selected: curWeight === 200 },
    { value: '300', label: 'Light (300)', selected: curWeight === 300 },
    { value: '400', label: 'Normal (400)', selected: curWeight === 400 },
    { value: '500', label: 'Medium (500)', selected: curWeight === 500 },
    { value: '700', label: 'Bold (700)', selected: curWeight === 700 },
  ]);
  fontWeightSection.appendChild(fontWeightSelect.el);
  registerSelect('fontWeight', fontWeightSelect);
  fontWeightSelect.onchange = () => { update({ fontWeight: Number(fontWeightSelect.value) }); };

  // --- Font Options (Nerd Font / Ligatures) ---
  const ligatures = switchRow('ligatures-toggle', t('enableLigatures'), current.enableLigatures,
    enableLigatures => update({ enableLigatures }), t('fontFeatureHint'));
  const ligToggle = ligatures.querySelector('input')!;

  // --- Encoding ---
  const encodingSection = document.createElement('div');
  encodingSection.className = 'settings-section';
  encodingSection.innerHTML = `<label>${t('encoding')}</label>`;
  const encodingSelect = createSettingsSelect([
    { value: 'utf-8', label: 'UTF-8', selected: current.encoding === 'utf-8' },
    { value: 'gbk', label: 'GBK', selected: current.encoding === 'gbk' },
    { value: 'gb18030', label: 'GB18030', selected: current.encoding === 'gb18030' },
    { value: 'big5', label: 'Big5', selected: current.encoding === 'big5' },
    { value: 'euc-jp', label: 'EUC-JP', selected: current.encoding === 'euc-jp' },
    { value: 'euc-kr', label: 'EUC-KR', selected: current.encoding === 'euc-kr' },
    { value: 'iso-8859-1', label: 'ISO-8859-1', selected: current.encoding === 'iso-8859-1' },
  ]);
  encodingSection.appendChild(encodingSelect.el);
  registerSelect('encoding', encodingSelect);
  encodingSelect.onchange = () => {
    update({ encoding: encodingSelect.value });
  };
  hint(encodingSection, t('encodingHint'));

  // --- Default Shell ---
  const shellSection = document.createElement('div');
  shellSection.className = 'settings-section';
  shellSection.innerHTML = `<label>${t('defaultShellSetting')}</label>`;
  const shellSelect = createSettingsSelect([
    { value: '', label: t('systemDefault'), selected: !current.defaultShell },
  ]);
  shellSection.appendChild(shellSelect.el);

  // Populate shell list asynchronously
  void invoke<{ path: string; name: string; is_default: boolean }[]>('list_available_shells').then((shells) => {
    for (const shell of shells) {
      const label = shell.is_default ? `${shell.name} (${t('defaultShell')})` : shell.name;
      shellSelect.addOption(shell.path, label, current.defaultShell === shell.path);
    }
    // If current defaultShell doesn't match any option, keep "System Default" selected
    if (current.defaultShell && !shells.some((s) => s.path === current.defaultShell)) {
      shellSelect.value = '';
    }
  }).catch(() => { /* shells unavailable */ });

  registerSelect('defaultShell', shellSelect);
  shellSelect.onchange = () => {
    current.defaultShell = shellSelect.value;
    update({ defaultShell: shellSelect.value });
  };
  hint(shellSection, t('defaultShellHint'));

  function updateFontToggles(): void {
    const def = getFontDef(current.fontFamily);
    ligToggle.disabled = !def?.supportsLigatures;
    if (!def?.supportsLigatures && ligToggle.checked) {
      ligToggle.checked = false;
      update({ enableLigatures: false });
    }
  }
  updateFontToggles();

  // --- Context Menu Integration ---
  const ctxMenuSection = switchRow('context-menu-toggle',
    t(isMacPlatform ? 'contextMenuIntegrationMac' : 'contextMenuIntegrationWin'), false, async enabled => {
      ctxMenuToggle.disabled = true;
      status.textContent = '';
      try {
        await invoke(enabled ? 'register_context_menu' : 'unregister_context_menu');
      } catch {
        ctxMenuToggle.checked = !enabled;
        status.textContent = t('settingsIntegrationError');
      } finally {
        ctxMenuToggle.disabled = false;
      }
    });
  const status = document.createElement('small');
  status.className = 'settings-row-hint';
  status.setAttribute('role', 'status');
  ctxMenuSection.querySelector('.settings-switch-text')!.append(status);
  const ctxMenuToggle = ctxMenuSection.querySelector('input')!;
  ctxMenuToggle.disabled = true;
  invoke<boolean>('is_context_menu_registered').then(registered => {
    ctxMenuToggle.checked = registered;
    ctxMenuToggle.disabled = false;
  }).catch(() => { status.textContent = t('settingsIntegrationUnavailable'); });

  // --- File Manager Font Size ---
  const fileManagerFontSection = rangeRow(t('fileManagerFontSize'), 'fm-font-slider', 10, 18, 1,
    current.fileManagerFontSize, pixels, fileManagerFontSize => update({ fileManagerFontSize }));

  // --- File Manager Mode (drawer / sidebar) ---
  const fmModeSection = document.createElement('div');
  fmModeSection.className = 'settings-section';
  fmModeSection.innerHTML = `<label>${t('fileManagerPosition')}</label>`;
  const fmModeSelect = createSettingsSelect([
    { value: 'drawer', label: t('fileManagerPositionDrawer'), selected: current.fileManagerMode === 'drawer' },
    { value: 'sidebar', label: t('fileManagerPositionSidebar'), selected: current.fileManagerMode === 'sidebar' },
  ]);
  fmModeSection.appendChild(fmModeSelect.el);
  registerSelect('fileManagerMode', fmModeSelect);
  fmModeSelect.onchange = () => {
    const fileManagerMode = fmModeSelect.value as 'drawer' | 'sidebar';
    update({ fileManagerMode });
    show(drawerLayoutRow, fileManagerMode === 'drawer');
  };
  hint(fmModeSection, t('fileManagerPositionHint'));

  // --- What double-click does with text and image files (same value as the
  // file list's "Open With" menu) ---
  const fileOpenSection = document.createElement('div');
  fileOpenSection.className = 'settings-section';
  fileOpenSection.innerHTML = `<label>${t('fileOpenPreferenceSetting')}</label>`;
  const fileOpenSelect = createSettingsSelect([
    { value: 'builtin', label: t('ctxMenuBuiltinEditor'), selected: current.fileOpenPreference !== 'system' },
    { value: 'system', label: t('ctxMenuSystemDefault'), selected: current.fileOpenPreference === 'system' },
  ]);
  fileOpenSection.appendChild(fileOpenSelect.el);
  registerSelect('fileOpenPreference', fileOpenSelect);
  fileOpenSelect.onchange = () => update({ fileOpenPreference: fileOpenSelect.value as AppSettings['fileOpenPreference'] });
  hint(fileOpenSection, t('fileOpenPreferenceHint'));

  // --- Thumbnail Toggle + Preview Refresh Rate ---
  const rateSection = document.createElement('div');
  rateSection.className = 'settings-section';
  rateSection.innerHTML = `<label>${t('previewRefreshRate')}</label>`;
  const rateSelect = createSettingsSelect([
    { value: '100', label: t('previewRate100'), selected: current.previewRefreshRate === 100 },
    { value: '500', label: t('previewRate500'), selected: current.previewRefreshRate === 500 },
    { value: '1000', label: t('previewRate1000'), selected: current.previewRefreshRate === 1000 },
    { value: '2000', label: t('previewRate2000'), selected: current.previewRefreshRate === 2000 },
    { value: '5000', label: t('previewRate5000'), selected: current.previewRefreshRate === 5000 },
  ]);
  rateSection.appendChild(rateSelect.el);
  rateSection.classList.add('settings-row-sub');
  hint(rateSection, t('previewRefreshRateHint'));
  registerSelect('previewRefreshRate', rateSelect);
  rateSelect.onchange = () => {
    const previewRefreshRate = parseInt(rateSelect.value, 10);
    update({ previewRefreshRate });
  };
  show(rateSection, current.enableThumbnail);
  const thumbnails = switchRow('enable-thumbnail-toggle', t('enableThumbnail'), current.enableThumbnail,
    enableThumbnail => {
      show(rateSection, enableThumbnail);
      update({ enableThumbnail });
    }, t('enableThumbnailHint'));

  // --- SSH tab title ---
  const titleSection = document.createElement('div');
  titleSection.className = 'settings-section';
  const titleLabel = document.createElement('label');
  titleLabel.textContent = t('sshTabTitleMode');
  titleSection.appendChild(titleLabel);
  const titleSelect = createSettingsSelect([
    { value: 'connection', label: t('sshTabTitleConnection'), selected: current.sshTabTitleMode === 'connection' },
    { value: 'terminal', label: t('sshTabTitleTerminal'), selected: current.sshTabTitleMode === 'terminal' },
  ]);
  titleSelect.el.setAttribute('aria-label', t('sshTabTitleMode'));
  titleSection.appendChild(titleSelect.el);
  registerSelect('sshTabTitleMode', titleSelect);
  titleSelect.onchange = () => update({ sshTabTitleMode: titleSelect.value as AppSettings['sshTabTitleMode'] });
  hint(titleSection, t('sshTabTitleHint'));

  // --- Remember Options ---
  const drawerLayoutRow = switchRow('remember-drawer-layout', t('rememberDrawerLayout'), current.rememberDrawerLayout,
    rememberDrawerLayout => update({ rememberDrawerLayout }));
  drawerLayoutRow.classList.add('settings-row-sub');
  show(drawerLayoutRow, current.fileManagerMode === 'drawer');
  const autoRestoreAiRow = switchRow('auto-restore-ai-history-toggle', t('autoRestoreAiHistoryOnConnect'),
    current.autoRestoreAiHistoryOnConnect, autoRestoreAiHistoryOnConnect => update({ autoRestoreAiHistoryOnConnect }));
  autoRestoreAiRow.classList.add('settings-row-sub');
  show(autoRestoreAiRow, current.autoOpenAiOnConnect);
  const autoOpenAi = switchRow('auto-open-ai-toggle', t('autoOpenAiOnConnect'), current.autoOpenAiOnConnect,
    autoOpenAiOnConnect => {
      show(autoRestoreAiRow, autoOpenAiOnConnect);
      update({ autoOpenAiOnConnect });
    }, t('autoOpenAiOnConnectHint'));

  // SSH Connections import/export
  const sshIoSection = document.createElement('div');
  sshIoSection.className = 'settings-section';
  sshIoSection.innerHTML = `<label>${t('sshSavedConnections')}</label>`;
  hint(sshIoSection, t('sshSavedConnectionsHint'));

  const sshIoStatus = document.createElement('div');
  sshIoStatus.className = 'settings-ssh-io-status';

  const sshIoBtnRow = document.createElement('div');
  sshIoBtnRow.className = 'settings-btn-row';

  const exportBtn = uiButton('settings-select');
  exportBtn.style.cursor = 'pointer';
  exportBtn.textContent = t('sshExportConnections');
  exportBtn.onclick = async () => {
    try {
      const result = await exportConnectionsToFile();
      if (result === undefined) {
        sshIoStatus.textContent = t('sshNoConnectionsToExport');
        sshIoStatus.className = 'settings-ssh-io-status ssh-status-error';
        return;
      }
      if (result) {
        sshIoStatus.textContent = formatSSHExportResult(result);
        sshIoStatus.className = 'settings-ssh-io-status ssh-status-success';
      }
    } catch {
      sshIoStatus.textContent = t('sshExportFailed');
      sshIoStatus.className = 'settings-ssh-io-status ssh-status-error';
    }
  };

  const importBtn = uiButton('settings-select');
  importBtn.style.cursor = 'pointer';
  importBtn.textContent = t('sshImportConnections');
  importBtn.onclick = async () => {
    const filePath = await open({
      multiple: false,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (filePath) {
      try {
        const content = await readTextFile(filePath as string);
        const result = await importConnectionsFromJSON(content);
        sshIoStatus.textContent = `${result.count} ${t('sshImportCount')}`;
        sshIoStatus.className = 'settings-ssh-io-status ssh-status-success';
        document.dispatchEvent(new CustomEvent('ssh-connections-changed'));
      } catch {
        sshIoStatus.textContent = t('sshImportInvalidFormat');
        sshIoStatus.className = 'settings-ssh-io-status ssh-status-error';
      }
    }
  };

  sshIoBtnRow.appendChild(exportBtn);
  sshIoBtnRow.appendChild(importBtn);
  sshIoSection.appendChild(sshIoBtnRow);
  sshIoSection.appendChild(sshIoStatus);

  sshIoSection.classList.add('settings-section-io');

  const sshConfigSection = document.createElement('div');
  sshConfigSection.className = 'settings-section settings-section-io';
  const sshConfigLabel = document.createElement('label');
  sshConfigLabel.textContent = t('sshOpenSshConfig');
  const sshConfigStatus = document.createElement('div');
  sshConfigStatus.className = 'settings-ssh-io-status';
  sshConfigStatus.setAttribute('role', 'status');
  sshConfigSection.append(sshConfigLabel, createOpenSshImportButton(sshConfigStatus), sshConfigStatus);

  const page = (key: string, label: string, icon: string, groups: HTMLElement[]): SettingsPage =>
    ({ key, label, icon, el: createPage(label, groups), searchable: true });

  return [
    page('appearance', t('settingsPageAppearance'), SETTINGS_ICONS.appearance, [
      createGroup(t('settingsGroupGeneral'), [langSection]),
      createGroup(t('settingsGroupTheme'), [colorSchemeSection, accentSection, darkThemeSection, lightThemeSection, uiFontSection]),
      createGroup(t('settingsGroupBackground'), [opacitySection, vibrancySection, bgImageSection, bgStrengthSection, aiBarOpacitySection]),
    ]),
    page('terminal', t('settingsPageTerminal'), SETTINGS_ICONS.terminal, [
      createGroup(t('settingsGroupFont'), [
        fontSection, fontFamilySection, sample,
        ...advancedRows('font', t('settingsAdvanced'), t('settingsFontAdvanced'), [
          cjkFontSection, fontWeightSection,
          switchRow('nerd-font-toggle', t('enableNerdFont'), current.enableNerdFont,
            enableNerdFont => {
              current.enableNerdFont = enableNerdFont;
              previewFont();
              update({ enableNerdFont });
            }, t('fontFeatureHint')),
          ligatures,
          switchRow('sharpness-toggle', t('fontSharpness'), current.fontSharpness,
            fontSharpness => update({ fontSharpness }), t('fontSharpnessHint')),
        ]),
      ]),
      createGroup(t('settingsGroupShell'), [shellSection, encodingSection]),
      createGroup(t('settingsGroupTerminalBehavior'), [
        ...createTerminalInputRows(current, update),
        switchRow('terminal-notifications-toggle', t('enableTerminalNotifications'), current.enableTerminalNotifications,
          enableTerminalNotifications => update({ enableTerminalNotifications }), t('terminalNotificationsHint')),
        switchRow('file-link-confirm-toggle', t('fileLinkSkipConfirmSetting'), !current.fileLinkSkipConfirm,
          confirm => update({ fileLinkSkipConfirm: !confirm }), t('fileLinkConfirmHint')),
      ]),
      createGroup(t('settingsGroupCommandAssist'), createCommandAssistRows(current, update)),
      createGroup(t('settingsGroupSnippets'), createSnippetRows(current, update)),
    ]),
    page('window', t('settingsPageTabsWindows'), SETTINGS_ICONS.window, [
      createGroup(t('settingsGroupWindow'), [
        switchRow('auto-new-session-toggle', t('autoNewSession'), current.autoNewSession,
          autoNewSession => update({ autoNewSession }), t('autoNewSessionHint')),
        switchRow('remember-window-size', t('rememberWindowSize'), current.rememberWindowSize,
          rememberWindowSize => update({ rememberWindowSize }), t('rememberWindowSizeHint')),
      ]),
      createGroup(t('settingsGroupTabs'), [titleSection, thumbnails, rateSection]),
      createGroup(t('settingsGroupSystem'), [ctxMenuSection]),
    ]),
    page('connections', t('settingsPageConnections'), SETTINGS_ICONS.connections, [
      createGroup(t('settingsGroupOnConnect'), [autoOpenAi, autoRestoreAiRow]),
      createGroup(t('settingsGroupImportExport'), [sshIoSection, sshConfigSection]),
      createGroup(t('settingsPageFileManager'), [fmModeSection, drawerLayoutRow, fileManagerFontSection], 'settings-files'),
      createGroup(t('settingsGroupFmOpen'), [fileOpenSection]),
    ]),
  ];
}
