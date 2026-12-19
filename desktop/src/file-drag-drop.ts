import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { isMacPlatform } from './app-state';
import {
  type TransferContext, handleDragEvent, uploadDirectory, uploadLocalFile, resetBatchConflictState,
} from './file-transfer-control';

interface DropTarget {
  context: () => TransferContext;
  listElement: HTMLElement;
}

// One native listener per webview. Resolve the active drawer at event time.
let registered = false;
let activeTarget: DropTarget | null = null;

export function setActiveDropTarget(target: DropTarget | null): void {
  activeTarget = target;
}

export function initializeDragAndDrop(): void {
  if (registered) {
    return;
  }
  registered = true;

  const appWindow = getCurrentWebviewWindow();
  let _sidebarHighlight: HTMLElement | null = null;

  appWindow.onDragDropEvent(async (event) => {
    const payload = event.payload as { type: string; paths?: string[]; position?: { x: number; y: number } };

    // Tauri v2 drag-drop position coordinate system varies by platform:
    // - macOS (WKWebView): already in logical (CSS) pixels — dividing by dpr would
    //   halve coordinates on Retina and shift elementFromPoint well above the cursor.
    // - Windows (WebView2) / Linux (WebKitGTK): physical pixels — must divide by dpr.
    const dpr = isMacPlatform ? 1 : (window.devicePixelRatio || 1);
    const cssX = payload.position ? payload.position.x / dpr : 0;
    const cssY = payload.position ? payload.position.y / dpr : 0;

    // Check if hovering/dropping over a sidebar
    const elemAtPoint = payload.position ? document.elementFromPoint(cssX, cssY) : null;
    const sidebarEl = elemAtPoint?.closest('.file-sidebar') as HTMLElement | null;

    if (sidebarEl && sidebarEl.style.display !== 'none') {
      const sessionId = sidebarEl.dataset.sessionId;
      if (!sessionId) return;
      const { DrawerManager } = await import('./drawer');
      const drawerInst = DrawerManager._getInstanceForSidebar(sessionId);
      const fm = drawerInst?.fileManager;
      if (!fm) return;

      if (payload.type === 'enter' || payload.type === 'over') {
        // Highlight drop target in sidebar tree
        const nodeEl = elemAtPoint?.closest('.tree-node[data-is-dir="true"]') as HTMLElement | null;
        const treeContainer = sidebarEl.querySelector('.sidebar-tree-container') as HTMLElement;

        // Determine new highlight target first, then clear old one if different
        const newTarget: HTMLElement | null = nodeEl
          ?? ((treeContainer?.contains(elemAtPoint) || elemAtPoint === treeContainer) ? treeContainer : null);

        if (_sidebarHighlight && _sidebarHighlight !== newTarget) {
          _sidebarHighlight.classList.remove('drop-target', 'drag-over');
        }

        if (newTarget === nodeEl && nodeEl) {
          nodeEl.classList.add('drop-target');
          _sidebarHighlight = nodeEl;
        } else if (newTarget === treeContainer) {
          treeContainer.classList.add('drag-over');
          _sidebarHighlight = treeContainer;
        }
      } else if (payload.type === 'leave' || payload.type === 'drop') {
        if (_sidebarHighlight) {
          _sidebarHighlight.classList.remove('drop-target', 'drag-over');
          _sidebarHighlight = null;
        }
        // Fallback: clear any lingering highlights across the whole sidebar
        sidebarEl.querySelectorAll<HTMLElement>('.drop-target, .drag-over').forEach(el => {
          el.classList.remove('drop-target', 'drag-over');
        });

        if (payload.type === 'leave') return;

        // Determine target directory
        const nodeEl = elemAtPoint?.closest('.tree-node') as HTMLElement | null;
        let targetDir: string | undefined;
        if (nodeEl) {
          const nodePath = nodeEl.dataset.path;
          const isDir = nodeEl.dataset.isDir === 'true';
          if (nodePath) {
            if (isDir) {
              targetDir = nodePath;
            } else {
              // Dropped on a file → use its parent directory
              const lastSlash = nodePath.lastIndexOf('/');
              targetDir = lastSlash > 0 ? nodePath.substring(0, lastSlash) : '/';
            }
          }
        }
        // Fall back to sidebar tree root
        if (!targetDir) {
          const { SidebarManager } = await import('./file-sidebar');
          if (SidebarManager.has(sessionId)) {
            targetDir = SidebarManager.getRootPath(sessionId) || '/';
          }
        }

        // Perform upload
        const filePaths = payload.paths ?? [];
        if (filePaths.length === 0) return;

        const { stat: fsStat } = await import('@tauri-apps/plugin-fs');
        const { validateFileName } = await import('./file-utils');
        const ctx = fm._transferCtx();
        ctx.setBatchUploadCount(filePaths.length);

        for (const filePath of filePaths) {
          try {
            const info = await fsStat(filePath);
            if (info.isDirectory) {
              const dirName = filePath.replace(/\\/g, '/').split('/').pop() || 'unknown';
              await uploadDirectory(ctx, filePath, dirName);
            } else {
              const fileName = filePath.replace(/\\/g, '/').split('/').pop() || 'unknown';
              if (!validateFileName(fileName)) continue;
              await uploadLocalFile(ctx, filePath, targetDir, true);
            }
          } catch (err) {
            console.error(`Sidebar drop upload failed: ${filePath}`, err);
          }
        }
        resetBatchConflictState(ctx);

        // Refresh sidebar tree
        const { SidebarManager } = await import('./file-sidebar');
        setTimeout(() => SidebarManager.refreshTree(sessionId), 500);
      }
      return; // handled by sidebar
    }

    // Clear sidebar highlight on leave/drop outside sidebar
    if (_sidebarHighlight) {
      _sidebarHighlight.classList.remove('drop-target', 'drag-over');
      _sidebarHighlight = null;
    }

    // Default: bottom drawer drag-drop handler
    const target = activeTarget;
    if (!target) return;
    await handleDragEvent(target.context(), payload, target.listElement);
  });
}
