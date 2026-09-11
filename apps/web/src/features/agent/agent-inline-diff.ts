export type TextChange = { kind: 'same' | 'added' | 'removed'; text: string };
/** Bound the quadratic middle comparison; long edits fall back to a changed span. */
export function inlineChanges(before: string, after: string): TextChange[] {
  const left = Array.from(before);
  const right = Array.from(after);
  let start = 0;
  let end = 0;
  while (start < left.length && start < right.length && left[start] === right[start]) start++;
  while (
    end < left.length - start &&
    end < right.length - start &&
    left[left.length - end - 1] === right[right.length - end - 1]
  )
    end++;
  const a = left.slice(start, left.length - end);
  const b = right.slice(start, right.length - end);
  const result: TextChange[] = [];
  const push = (kind: TextChange['kind'], text: string) => {
    if (!text) return;
    const last = result.at(-1);
    if (last?.kind === kind) last.text += text;
    else result.push({ kind, text });
  };
  push('same', left.slice(0, start).join(''));
  if (a.length * b.length > 160_000) {
    push('removed', a.join(''));
    push('added', b.join(''));
  } else {
    const rows = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--)
      for (let j = b.length - 1; j >= 0; j--)
        rows[i]![j] = a[i] === b[j] ? rows[i + 1]![j + 1]! + 1 : Math.max(rows[i + 1]![j]!, rows[i]![j + 1]!);
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) {
        push('same', a[i++]!);
        j++;
      } else if (i < a.length && (j === b.length || rows[i + 1]![j]! >= rows[i]![j + 1]!)) push('removed', a[i++]!);
      else push('added', b[j++]!);
    }
  }
  push('same', end ? left.slice(-end).join('') : '');
  return result;
}
