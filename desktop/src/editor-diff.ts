// Bound both the LCS table and the number of DOM nodes in the preview.
export const MAX_PREVIEW_CHARS = 1_000_000;
export const MAX_PREVIEW_LINES = 30_000;
export interface ChangeLine {
  kind: '+' | '-';
  line: number;
  text: string;
}

export function changedLines(before: string, after: string): ChangeLine[] | null {
  if (Math.max(before.length, after.length) > MAX_PREVIEW_CHARS) return null;
  const lines = (s: string) => s ? s.split('\n') : [];
  const a = lines(before), b = lines(after);
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const rows = endA - start, cols = endB - start;
  if (rows * cols > 2_000_000 || Math.abs(rows - cols) > 2000) return null;
  const stride = cols + 1;
  const lengths = new Uint32Array((rows + 1) * stride);
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = cols - 1; j >= 0; j--) {
      const k = i * stride + j;
      lengths[k] = a[start + i] === b[start + j]
        ? 1 + lengths[k + stride + 1] : Math.max(lengths[k + stride], lengths[k + 1]);
    }
  }
  const changes: ChangeLine[] = [];
  let i = 0, j = 0;
  while (i < rows || j < cols) {
    const k = i * stride + j;
    if (i < rows && j < cols && a[start + i] === b[start + j]) {
      i++;
      j++;
    } else if (j === cols || (i < rows && lengths[k + stride] >= lengths[k + 1])) {
      changes.push({ kind: '-', line: start + i + 1, text: a[start + i++] });
    } else {
      changes.push({ kind: '+', line: start + j + 1, text: b[start + j++] });
    }
    if (changes.length > 2000) return null;
  }
  return changes;
}
