import type { EditorBlock, EditorDocument } from './content-schema';
import { getContentTypeDefinition } from './content-definitions';

export type ContentChangeKind = 'inserted' | 'deleted' | 'moved' | 'text' | 'attributes' | 'resources';
export type ContentChangeSummary = {
  titleChanged: boolean;
  blocks: Array<{ blockId: string; changes: ContentChangeKind[] }>;
};
type Snapshot = { title: string; content: EditorDocument };
type Entry = { node: EditorBlock; parent: string | null };
function resourceKeys(node: EditorBlock): Set<string> {
  const keys = new Set(getContentTypeDefinition(node.type)?.assetAttributes ?? []);
  if (node.type === 'assetImage' || node.type === 'attachment') {
    for (const key of ['filename', 'mimeType', 'size']) keys.add(key);
  }
  return keys;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}
function index(document: EditorDocument): Map<string, Entry> {
  const entries = new Map<string, Entry>();
  function visit(node: EditorBlock, parent: string | null): void {
    const id = node.attrs?.blockId;
    if (typeof id === 'string') {
      entries.set(id, { node, parent });
      parent = id;
    }
    for (const child of node.content ?? []) visit(child, parent);
  }
  visit(document, null);
  return entries;
}
// The LIS keeps the largest unchanged sibling sequence; insertion/deletion shifts disappear.
function stableIds(ids: string[], positions: Map<string, number>): Set<string> {
  const tails: number[] = [];
  const previous = new Array<number>(ids.length).fill(-1);
  ids.forEach((id, i) => {
    const position = positions.get(id)!;
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (positions.get(ids[tails[middle]!]!)! < position) low = middle + 1;
      else high = middle;
    }
    if (low > 0) previous[i] = tails[low - 1]!;
    tails[low] = i;
  });
  const stable = new Set<string>();
  let cursor = tails.at(-1) ?? -1;
  while (cursor >= 0) {
    stable.add(ids[cursor]!);
    cursor = previous[cursor]!;
  }
  return stable;
}
function localText(node: EditorBlock): string {
  return (
    (node.text ?? '') +
    (node.content ?? [])
      .filter(child => typeof child.attrs?.blockId !== 'string')
      .map(localText)
      .join('')
  );
}
function localAttributes(node: EditorBlock): unknown {
  const children = (node.content ?? []).filter(child => typeof child.attrs?.blockId !== 'string');
  // Equivalent adjacent text runs have the same formatting regardless of segmentation.
  const inline: { value: unknown; length?: number }[] = [];
  let previousTextStyle: string | undefined;
  for (const child of children) {
    const value = localAttributes(child);
    const style = child.type === 'text' ? canonical(value) : undefined;
    if (style !== undefined && style === previousTextStyle) {
      const previous = inline[inline.length - 1]!;
      previous.length = (previous.length ?? 0) + (child.text?.length ?? 0);
    } else inline.push({ value, ...(child.type === 'text' ? { length: child.text?.length ?? 0 } : {}) });
    previousTextStyle = style;
  }
  const onlyPlainText = children.every(child => child.type === 'text' && !child.marks?.length);
  return {
    type: node.type,
    attrs: Object.fromEntries(
      Object.entries(node.attrs ?? {}).filter(([key]) => key !== 'blockId' && !resourceKeys(node).has(key)),
    ),
    marks: node.marks ?? [],
    // Addressable descendants own their changes. Text is compared separately.
    content: onlyPlainText ? [] : inline,
  };
}
function resources(node: EditorBlock): unknown {
  return Object.fromEntries(Object.entries(node.attrs ?? {}).filter(([key]) => resourceKeys(node).has(key)));
}

/** Pure net comparison of validated snapshots, independent of the operations used. */
export function summarizeContentChanges(before: Snapshot, after: Snapshot): ContentChangeSummary {
  const oldEntries = index(before.content);
  const newEntries = index(after.content);
  const moved = new Set<string>();
  const siblings = new Map<string | null, string[]>();
  for (const [id, entry] of newEntries) {
    const old = oldEntries.get(id);
    if (!old) continue;
    if (old.parent !== entry.parent) {
      moved.add(id);
      continue;
    }
    const group = siblings.get(entry.parent) ?? [];
    group.push(id);
    siblings.set(entry.parent, group);
  }
  const oldPositions = new Map([...oldEntries.keys()].map((id, i) => [id, i]));
  for (const ids of siblings.values()) {
    const stable = stableIds(ids, oldPositions);
    for (const id of ids) if (!stable.has(id)) moved.add(id);
  }
  const blocks: ContentChangeSummary['blocks'] = [];
  for (const id of new Set([...oldEntries.keys(), ...newEntries.keys()])) {
    const old = oldEntries.get(id);
    const next = newEntries.get(id);
    const changes: ContentChangeKind[] = [];
    if (!old) changes.push('inserted');
    else if (!next) changes.push('deleted');
    else {
      if (moved.has(id)) changes.push('moved');
      if (localText(old.node) !== localText(next.node)) changes.push('text');
      if (canonical(localAttributes(old.node)) !== canonical(localAttributes(next.node))) changes.push('attributes');
      if (canonical(resources(old.node)) !== canonical(resources(next.node))) changes.push('resources');
    }
    if (changes.length) blocks.push({ blockId: id, changes });
  }
  return { titleChanged: before.title !== after.title, blocks };
}
