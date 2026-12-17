const glyph = (path: string, frame = '') =>
  `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${frame}<path d="${path}"/></svg>`;
const panel = '<rect x="2" y="4" width="20" height="16" rx="3"/>';
const ring = '<circle cx="12" cy="12" r="9.5"/>';

const icons = {
  home: glyph('M3 10 12 3l9 7v9q0 2-2 2h-5v-7h-4v7H5q-2 0-2-2Z'),
  settings: glyph('M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0'),
  plus: glyph('M4 12h16M12 4v16'),
  terminal: glyph('M7 9l3 3-3 3m6 0h4', panel),
  gallery: glyph('M3 3h7v10H3zM14 3h7v6h-7zM3 17h7v4H3zM14 13h7v8h-7z'),
  ssh: glyph('M7 8h10M7 16h5M15 13l4 3-4 3', panel),
  server: glyph('M7 8h.1M7 16h.1M3 12h18', panel),
  chevronLeft: glyph('m15 5-7 7 7 7'),
  chevronRight: glyph('m9 5 7 7-7 7'),
  pin: glyph('M8 3h8l-1 8 4 4H5l4-4zM12 15v6'),
  star: glyph('m12 3 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9Z'),
  recent: glyph('M3 4v6h6M3.4 10a9 9 0 1 1 1 7M12 7v5l3 2'),
  folder: glyph('M3 18V6q0-2 2-2h5l2 3h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2ZM3 10h18'),
  workspace: glyph('m2 7 10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5'),
  search: glyph('m16 16 5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0'),
  monitor: glyph('M2 12h5l3-8 4 16 3-8h5'),
  ai: glyph('M10 5Q11 13 19 14Q11 15 10 23Q9 15 1 14Q9 13 10 5ZM18 1v8M14 5h8'),
  more: glyph('M5 12h.1M12 12h.1M19 12h.1'),
  window: glyph('M2 9h20M6 6.5h.1M9 6.5h.1', panel),
  shortcuts: glyph('M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8', panel),
  about: glyph('M12 11v5m0-9v.2', ring),
  appearance: glyph('M12 3v18M12 7l3-3M12 12l6-6M12 17l8-8M14 21l7-7', ring),
  // Three rounded bars sharing a left edge, longest on top: the conventional
  // "sort" affordance. Deliberately direction-neutral — the menu it opens carries
  // the sort modes and marks the active one, so the button itself does not claim
  // ascending or descending.
  //
  // This is the one entry drawn on a 14-unit grid instead of 24, because it renders
  // at exactly 14px in the connection list toolbar: scaling a 24-unit grid down to 14px lands
  // every coordinate on a fractional pixel and softens the edges, which is what made
  // the text glyph it replaced look muddy. It is drawn with solid rects (not strokes)
  // on integer coordinates, so scaling is exactly 1:1 and every edge stays sharp.
  // The viewBox and the CSS size in `.hcm-sort-btn svg` have to stay in step.
  sort: '<svg viewBox="0 0 14 14" aria-hidden="true"><rect x="2" y="2" width="10" height="2" rx="1" fill="currentColor"/><rect x="2" y="6" width="7" height="2" rx="1" fill="currentColor"/><rect x="2" y="10" width="4" height="2" rx="1" fill="currentColor"/></svg>',
};

export type IconName = keyof typeof icons;

export function icon(name: IconName): string {
  return icons[name];
}

/** Generate a file icon SVG: colored document with transparent cutout extension text */
function fileExtIcon(ext: string, color: string = '#6b7280'): string {
  const label = ext.toUpperCase().slice(0, 4);
  const fontSize = label.length > 3 ? 5.5 : label.length > 2 ? 6.5 : 7.5;
  const maskId = `m${ext.replace(/[^a-z0-9]/gi, '')}`;
  return `<svg viewBox="0 0 16 16" width="16" height="16" xmlns="http://www.w3.org/2000/svg">`
    + `<defs><mask id="${maskId}"><rect width="16" height="16" fill="#fff"/>`
    + `<text x="7.5" y="14.2" text-anchor="middle" font-size="${fontSize}" font-family="ui-monospace,'SF Mono',monospace" font-weight="800" fill="#000">${label}</text>`
    + `</mask></defs>`
    + `<path d="M1 .5h9L14 4.5V15.5H1z" fill="${color}" stroke="${color}" stroke-width=".3" mask="url(#${maskId})"/>`
    + `<path d="M10 .5v4H14" fill="${color}" opacity=".5"/>`
    + `</svg>`;
}

const fileIcons: Record<string, string> = {
  folder:       `<svg viewBox="0 0 16 16" width="14" height="14" fill="var(--accent)" stroke="none"><path d="M1.5 2h4.3l1.4 1.5H14.5a1 1 0 0 1 1 1V13a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z"/></svg>`,
  'file-code':  fileExtIcon('{ }', '#e06c75'),
  'file-config': fileExtIcon('cfg', '#98c379'),
  'file-image': fileExtIcon('img', '#d19a66'),
  'file-archive': fileExtIcon('zip', '#e5c07b'),
  'file-doc':   fileExtIcon('doc', '#61afef'),
  'file-text':  fileExtIcon('txt', '#9ca3af'),
  'file-shell': fileExtIcon('sh', '#98c379'),
  'file-video': fileExtIcon('vid', '#c678dd'),
  'file-audio': fileExtIcon('mp3', '#c678dd'),
  'file-lock':  fileExtIcon('🔒', '#e5c07b'),
  'file-binary': fileExtIcon('bin', '#6b7280'),
  'file-symlink': `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 1.5h6l3.5 3.5v10H3z"/><path d="M9 1.5v3.5h3.5"/><path d="M5.5 10.5h3a1.5 1.5 0 0 0 0-3H7.5"/><path d="M7 9l-2 1.5L7 12"/></svg>`,
  'file-default': `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 1.5h6l3.5 3.5v10H3z"/><path d="M9 1.5v3.5h3.5"/></svg>`,
};

// Extension to icon type mapping
const extMap: Record<string, string> = {
  // Code
  js: 'file-code', ts: 'file-code', jsx: 'file-code', tsx: 'file-code',
  py: 'file-code', go: 'file-code', rs: 'file-code', rb: 'file-code',
  c: 'file-code', cpp: 'file-code', h: 'file-code', hpp: 'file-code',
  java: 'file-code', kt: 'file-code', swift: 'file-code', cs: 'file-code',
  php: 'file-code', vue: 'file-code', svelte: 'file-code',
  css: 'file-code', scss: 'file-code', less: 'file-code',
  html: 'file-code', htm: 'file-code',
  sql: 'file-code', r: 'file-code', lua: 'file-code', zig: 'file-code',
  // Config
  json: 'file-config', yaml: 'file-config', yml: 'file-config',
  toml: 'file-config', xml: 'file-config', ini: 'file-config',
  env: 'file-config', conf: 'file-config', cfg: 'file-config',
  properties: 'file-config',
  // Image
  png: 'file-image', jpg: 'file-image', jpeg: 'file-image',
  gif: 'file-image', svg: 'file-image', webp: 'file-image',
  ico: 'file-image', bmp: 'file-image', tiff: 'file-image',
  // Archive
  zip: 'file-archive', tar: 'file-archive', gz: 'file-archive',
  rar: 'file-archive', '7z': 'file-archive', bz2: 'file-archive',
  xz: 'file-archive', zst: 'file-archive', tgz: 'file-archive',
  // Document
  pdf: 'file-doc', doc: 'file-doc', docx: 'file-doc',
  xls: 'file-doc', xlsx: 'file-doc', ppt: 'file-doc', pptx: 'file-doc',
  odt: 'file-doc', ods: 'file-doc', odp: 'file-doc', csv: 'file-doc',
  // Text
  txt: 'file-text', md: 'file-text', rst: 'file-text', log: 'file-text',
  // Shell
  sh: 'file-shell', bash: 'file-shell', zsh: 'file-shell',
  fish: 'file-shell', bat: 'file-shell', cmd: 'file-shell', ps1: 'file-shell',
  // Video
  mp4: 'file-video', mkv: 'file-video', avi: 'file-video',
  mov: 'file-video', webm: 'file-video', flv: 'file-video',
  // Audio
  mp3: 'file-audio', wav: 'file-audio', flac: 'file-audio',
  ogg: 'file-audio', aac: 'file-audio', m4a: 'file-audio', wma: 'file-audio',
  // Lock
  lock: 'file-lock',
  // Binary
  exe: 'file-binary', bin: 'file-binary', so: 'file-binary',
  dylib: 'file-binary', dll: 'file-binary', o: 'file-binary', a: 'file-binary',
};

// Special filename mappings
const nameMap: Record<string, string> = {
  'Makefile': 'file-code', 'Dockerfile': 'file-config',
  'Containerfile': 'file-config', '.gitignore': 'file-config',
  '.dockerignore': 'file-config', '.editorconfig': 'file-config',
  '.eslintrc': 'file-config', '.prettierrc': 'file-config',
  'LICENSE': 'file-doc', 'README': 'file-text',
};

// Non-editable icon types (binary, media, documents that need special readers)
const nonEditableTypes = new Set([
  'file-image', 'file-archive', 'file-binary', 'file-video', 'file-audio', 'file-lock',
]);

// File extensions that are text despite being classified under non-editable icon types
const editableExceptions = new Set(['csv', 'svg']);

/**
 * Check if a file can be opened in the text editor.
 * Returns true for code, config, text, shell, and unknown (no extension) files.
 */
export function isEditableFile(name: string): boolean {
  const baseName = name.split('/').pop() || name;

  // Check special filenames first
  if (nameMap[baseName]) {
    return !nonEditableTypes.has(nameMap[baseName]);
  }

  // Check extension
  const dotIdx = baseName.lastIndexOf('.');
  if (dotIdx > 0) {
    const ext = baseName.substring(dotIdx + 1).toLowerCase();
    if (editableExceptions.has(ext)) return true;
    if (extMap[ext]) return !nonEditableTypes.has(extMap[ext]);
  }

  // No extension / unknown → treat as editable (common on Linux)
  return true;
}

// Extension → color for ext-label icons
const extColorMap: Record<string, string> = {
  // Code (red-ish)
  js: '#e06c75', ts: '#3178c6', jsx: '#e06c75', tsx: '#3178c6',
  py: '#3572a5', go: '#00add8', rs: '#dea584', rb: '#cc342d',
  c: '#555', cpp: '#f34b7d', h: '#555', hpp: '#f34b7d',
  java: '#b07219', kt: '#a97bff', swift: '#f05138', cs: '#178600',
  php: '#4f5d95', vue: '#42b883', svelte: '#ff3e00',
  html: '#e34c26', css: '#563d7c', scss: '#c6538c', less: '#1d365d',
  // Config (green)
  json: '#98c379', yaml: '#98c379', yml: '#98c379', toml: '#98c379',
  xml: '#98c379', ini: '#98c379', env: '#98c379',
  // Shell (green)
  sh: '#4eaa25', bash: '#4eaa25', zsh: '#4eaa25', ps1: '#012456',
  // Doc (blue)
  md: '#61afef', pdf: '#e5252a', doc: '#2b579a', xls: '#217346', ppt: '#d24726',
  // Media
  png: '#d19a66', jpg: '#d19a66', svg: '#ffb13b', mp4: '#c678dd', mp3: '#c678dd',
  // Archive
  zip: '#e5c07b', tar: '#e5c07b', gz: '#e5c07b',
};

/** 把基础图标包成"图标 + 右下角链接角标"的结构,用于符号链接 */
function withSymlinkBadge(baseIcon: string): string {
  // 角标:右下角的小箭头(↗),用 SVG 画出来,通过 CSS 绝对定位
  const badge = `<svg class="icon-symlink-badge" viewBox="0 0 16 16" width="9" height="9" fill="#ffb13b" stroke="#1a1a1a" stroke-width="0.8"><circle cx="8" cy="8" r="7"/><path d="M5.5 10.5l5-5M6.5 5.5h4v4" fill="none" stroke="#1a1a1a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return `<span class="icon-symlink-wrap">${baseIcon}${badge}</span>`;
}

export function getFileIcon(name: string, isDir: boolean, isLink?: boolean): string {
  // 计算基础图标(不考虑链接),最后再按需加链接角标
  if (isDir) {
    const folderIcon = fileIcons['folder'];
    return isLink ? withSymlinkBadge(folderIcon) : folderIcon;
  }

  const baseName = name.split('/').pop() || name;
  const baseIcon = computeFileIcon(baseName);
  return isLink ? withSymlinkBadge(baseIcon) : baseIcon;
}

/** 不考虑符号链接的纯文件图标计算(供 getFileIcon 内部调用) */
function computeFileIcon(baseName: string): string {
  // Special filenames (Makefile, Dockerfile, .gitignore, etc.)
  if (nameMap[baseName]) {
    const labelMap: Record<string, [string, string]> = {
      'Makefile': ['MAKE', '#e06c75'], 'Dockerfile': ['DOCK', '#2496ed'],
      'LICENSE': ['LIC', '#e5c07b'], 'README': ['READ', '#61afef'],
    };
    if (labelMap[baseName]) return fileExtIcon(labelMap[baseName][0], labelMap[baseName][1]);
    return fileExtIcon('CFG', '#98c379'); // .gitignore, .editorconfig, etc.
  }

  // Dotfiles without extension (.bashrc, .zshrc, .profile, etc.) → config
  if (baseName.startsWith('.') && !baseName.includes('.', 1)) {
    return fileExtIcon('CFG', '#98c379');
  }

  // Extract extension
  const dotIdx = baseName.lastIndexOf('.');
  if (dotIdx > 0) {
    const ext = baseName.substring(dotIdx + 1).toLowerCase();
    if (extMap[ext] || extColorMap[ext]) {
      const color = extColorMap[ext] || '#9ca3af';
      return fileExtIcon(ext, color);
    }
    return fileExtIcon('?', '#6b7280');
  }

  return fileExtIcon('?', '#6b7280');
}
