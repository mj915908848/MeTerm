// Snapshot remote paths before the native directory picker takes focus.
// The tree can contain files from different directories with identical names.
export interface DownloadSelection {
  path: string;
  isDir: boolean;
  size: number;
}

export function drawerDownloads(dir: string, names: string[], listing: { name: string; is_dir: boolean; size: number }[]): DownloadSelection[] {
  const byName = new Map(listing.map(file => [file.name, file]));
  const prefix = dir.endsWith('/') ? dir : dir + '/';
  return names.flatMap(name => {
    const info = byName.get(name);
    return info ? [{ path: prefix + name, isDir: info.is_dir, size: info.size }] : [];
  });
}

export function planDownloads(selection: DownloadSelection[], windows: boolean) {
  const files: { remotePath: string; filename: string; fileSize: number }[] = [];
  const used = new Set<string>();
  const next = new Map<string, number>();
  const key = (s: string) => s.normalize('NFC').toUpperCase();
  for (const { path, isDir, size } of selection) {
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (isDir || !name || name === '.' || name === '..' || /[\\\x00-\x1f]/.test(name)) continue;
    if (windows && (/[<>:"|?*]|[. ]$/.test(name)
        || /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(\.|$)/i.test(name))) continue;
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    let filename = name;
    let n = next.get(key(name)) ?? 2;
    while (used.has(key(filename))) filename = `${stem} (${n++})${ext}`;
    next.set(key(name), n);
    used.add(key(filename));
    files.push({ remotePath: path, filename, fileSize: size });
  }
  return { files, skipped: selection.length - files.length };
}
