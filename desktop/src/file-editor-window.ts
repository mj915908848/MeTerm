import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { EDITOR_WINDOW_LABEL } from './file-editor-events';
import { createUtilityWindow } from './window-utils';

export async function openEditorWindow(): Promise<void> {
  const existing = await WebviewWindow.getByLabel(EDITOR_WINDOW_LABEL);
  if (existing) {
    void existing.show();
    void existing.setFocus();
    return;
  }

  // Restore persisted size or use defaults
  const DEFAULT_W = 960, DEFAULT_H = 680;
  let w = DEFAULT_W, h = DEFAULT_H;
  try {
    const saved = localStorage.getItem('meterm-editor-window-size');
    if (saved) {
      const s = JSON.parse(saved) as { width: number; height: number };
      if (s.width >= 400 && s.height >= 300) { w = s.width; h = s.height; }
    }
  } catch { /* ignore */ }

  try {
    await createUtilityWindow({
      label: EDITOR_WINDOW_LABEL,
      url: '?window=editor',
      title: 'MeTerm Editor',
      width: w,
      height: h,
      resizable: true,
    });
    setTimeout(async () => {
      const w = await WebviewWindow.getByLabel(EDITOR_WINDOW_LABEL);
      if (w) void w.show().then(() => w.setFocus());
    }, 150);
  } catch (e) {
    console.error('Failed to create editor window:', e);
  }
}
