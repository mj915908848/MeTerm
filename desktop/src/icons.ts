import {
  Columns2, Rows2, Activity, AppWindow, ArrowDown, ArrowLeftRight, ArrowRight, ArrowUp, ArrowUpDown,
  ArrowUpRight, Blocks, Bookmark, Bot, Brain, ChartColumn, Check,
  ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleAlert, CircleCheck, CircleHelp,
  CircleX, ClipboardList, Command, Container, Contrast, Copy, CornerDownLeft,
  Download, Ellipsis, Eye, EyeOff, File, FileArchive, FileCode,
  FileCog, FileDigit, FileImage, FileLock, FileMusic, FilePen, FileSearch,
  FileSymlink, FileText, FileVideo, Folder, FolderOpen, FolderSearch, Gauge,
  GitBranch, Globe, GripVertical, Hammer, HardDrive, History, House,
  Info, KeyRound, Keyboard, LayoutGrid, Lightbulb, ListChecks, ListFilter,
  ListRestart, LoaderCircle, LockKeyhole, LockKeyholeOpen, MessageCircle, Minus, MonitorCheck,
  NotebookPen, Package, PanelBottom, PanelLeft, PanelRight, PanelsTopLeft, Paperclip,
  Pencil, Pin, Plus, RefreshCw, Search, Server, Settings,
  ShieldAlert, ShieldCheck, ShieldEllipsis, ShieldOff, ShieldQuestionMark, Sparkles, Square,
  SquarePen, SquareTerminal, Star, Terminal, TextSelect, Trash2, TriangleAlert,
  Unplug, Upload, UserCheck, Wrench, X, Zap,
} from 'lucide';

const icons = {
  columns: Columns2,
  rows: Rows2,
  home: House,
  settings: Settings,
  plus: Plus,
  terminal: SquareTerminal,
  gallery: LayoutGrid,
  ssh: Server,
  server: Server,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  pin: Pin,
  star: Star,
  recent: History,
  folder: Folder,
  search: Search,
  monitor: Activity,
  ai: Sparkles,
  more: Ellipsis,
  window: AppWindow,
  shortcuts: Keyboard,
  about: Info,
  appearance: Contrast,
  sort: ListFilter,
  arrowDown: ArrowDown,
  arrowLeftRight: ArrowLeftRight,
  arrowRight: ArrowRight,
  arrowUp: ArrowUp,
  arrowUpDown: ArrowUpDown,
  arrowUpRight: ArrowUpRight,
  blocks: Blocks,
  bookmark: Bookmark,
  bot: Bot,
  brain: Brain,
  chartColumn: ChartColumn,
  check: Check,
  chevronDown: ChevronDown,
  chevronUp: ChevronUp,
  circleAlert: CircleAlert,
  circleCheck: CircleCheck,
  circleHelp: CircleHelp,
  circleX: CircleX,
  clipboardList: ClipboardList,
  command: Command,
  container: Container,
  copy: Copy,
  cornerDownLeft: CornerDownLeft,
  download: Download,
  eye: Eye,
  eyeOff: EyeOff,
  file: File,
  fileArchive: FileArchive,
  fileCode: FileCode,
  fileCog: FileCog,
  fileDigit: FileDigit,
  fileImage: FileImage,
  fileLock: FileLock,
  fileMusic: FileMusic,
  filePen: FilePen,
  fileSearch: FileSearch,
  fileSymlink: FileSymlink,
  fileText: FileText,
  fileVideo: FileVideo,
  folderOpen: FolderOpen,
  folderSearch: FolderSearch,
  gauge: Gauge,
  gitBranch: GitBranch,
  globe: Globe,
  gripVertical: GripVertical,
  hammer: Hammer,
  hardDrive: HardDrive,
  keyRound: KeyRound,
  lightbulb: Lightbulb,
  listChecks: ListChecks,
  listRestart: ListRestart,
  loaderCircle: LoaderCircle,
  lockKeyhole: LockKeyhole,
  lockKeyholeOpen: LockKeyholeOpen,
  messageCircle: MessageCircle,
  minus: Minus,
  monitorCheck: MonitorCheck,
  notebookPen: NotebookPen,
  package: Package,
  panelBottom: PanelBottom,
  panelLeft: PanelLeft,
  panelRight: PanelRight,
  panelsTopLeft: PanelsTopLeft,
  paperclip: Paperclip,
  pencil: Pencil,
  refreshCw: RefreshCw,
  shieldAlert: ShieldAlert,
  shieldCheck: ShieldCheck,
  shieldEllipsis: ShieldEllipsis,
  shieldOff: ShieldOff,
  shieldQuestionMark: ShieldQuestionMark,
  square: Square,
  squarePen: SquarePen,
  textSelect: TextSelect,
  trash2: Trash2,
  triangleAlert: TriangleAlert,
  unplug: Unplug,
  upload: Upload,
  userCheck: UserCheck,
  wrench: Wrench,
  x: X,
  zap: Zap,
};

export type IconName = keyof typeof icons;

// Serialize only bundled Lucide geometry. Callers supply static CSS classes and semantic colors.
export function icon(name: IconName, size = 16, className = '', color = 'currentColor'): string {
  const body = icons[name].map(([tag, props]) => {
    const attrs = Object.entries(props).map(([key, value]) => `${key}="${value}"`).join(' ');
    return `<${tag} ${attrs}/>`;
  }).join('');
  const cls = className ? ` class="${className}"` : '';
  return `<svg${cls} width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="${color}" stroke-width="${size < 15 ? 2 : 1.75}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

const fileIcons: Record<string, IconName> = {
  'file-code': 'fileCode',
  'file-config': 'fileCog',
  'file-image': 'fileImage',
  'file-archive': 'fileArchive',
  'file-doc': 'fileText',
  'file-text': 'fileText',
  'file-shell': 'terminal',
  'file-video': 'fileVideo',
  'file-audio': 'fileMusic',
  'file-lock': 'fileLock',
  'file-binary': 'fileDigit',
  'file-symlink': 'fileSymlink',
  'file-default': 'file',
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

export function getFileIcon(name: string, isDir: boolean, isLink?: boolean): string {
  const base = name.split('/').pop() || name;
  const ext = base.slice(base.lastIndexOf('.') + 1).toLowerCase();
  const type = nameMap[base] || (base.startsWith('.') && !base.includes('.', 1)
    ? 'file-config' : base.includes('.') && extMap[ext]);
  const symbol = isDir ? 'folder' : type && fileIcons[type] || 'file';
  const svg = icon(symbol);
  if (!isLink) return svg;
  return `<span class="icon-symlink-wrap">${svg}${icon('arrowUpRight', 10, 'icon-symlink-badge')}</span>`;
}
