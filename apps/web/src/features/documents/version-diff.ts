import type { EditorBlock, EditorDocument } from '@dontskb/editor';

export interface VersionComparisonSnapshot {
  title: string;
  content: EditorDocument;
}
export interface BlockChange {
  kind: 'added' | 'removed' | 'modified' | 'moved';
  moved: boolean;
  before: EditorBlock | undefined;
  after: EditorBlock | undefined;
  beforePosition: number | undefined;
  afterPosition: number | undefined;
}

/** Object key order is not part of the content format; array/mark order is. */
export function serializeVersionBlock(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(serializeVersionBlock).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    return `{${Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${serializeVersionBlock(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function blockIdentity(node: EditorBlock): string | undefined {
  if (typeof node.attrs?.blockId === 'string') return node.attrs.blockId;
  // Old list/table containers lack their own ids, but their descendants have them.
  for (const child of node.content ?? []) {
    const identity = blockIdentity(child);
    if (identity !== undefined) return `container:${node.type}:${identity}`;
  }
  return undefined;
}

/** Stable subsequence distinguishes actual reordering from index shifts on insertion. */
function stablePositions(sequence: number[]): Set<number> {
  const tails: number[] = [];
  const predecessors = sequence.map(() => -1);
  sequence.forEach((value, index) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (sequence[tails[middle]!]! < value) low = middle + 1;
      else high = middle;
    }
    predecessors[index] = low === 0 ? -1 : tails[low - 1]!;
    tails[low] = index;
  });
  const stable = new Set<number>();
  for (let index = tails.at(-1) ?? -1; index !== -1; index = predecessors[index]!) stable.add(sequence[index]!);
  return stable;
}

interface AssetChange {
  assetId: string;
  label: string;
  blockId: string;
}
function assetReferences(content: EditorDocument): Map<string, AssetChange> {
  const references = new Map<string, AssetChange>();
  function visit(node: EditorBlock, path: string) {
    const blockId = typeof node.attrs?.blockId === 'string' ? node.attrs.blockId : path;
    const keys =
      node.type === 'diagram'
        ? ['sourceAssetId', 'previewAssetId']
        : node.type === 'attachment' || node.type === 'assetImage'
          ? ['assetId']
          : [];
    for (const key of keys) {
      const assetId = node.attrs?.[key];
      if (typeof assetId === 'string')
        references.set(`${blockId}:${key}:${assetId}`, {
          assetId,
          blockId,
          label:
            typeof node.attrs?.filename === 'string'
              ? node.attrs.filename
              : node.type === 'diagram'
                ? key === 'sourceAssetId'
                  ? '图表源文件'
                  : '图表预览图'
                : '图片',
        });
    }
    node.content?.forEach((child, index) => visit(child, `${path}/${index}`));
  }
  visit(content, 'doc');
  return references;
}

export function compareDocumentVersions(current: VersionComparisonSnapshot, target: VersionComparisonSnapshot) {
  const before = current.content.content ?? [];
  const after = target.content.content ?? [];
  const beforeIds = before.map(blockIdentity);
  const afterIds = after.map(blockIdentity);
  const matched = new Map<number, number>();
  const used = new Set<number>();
  // Match explicit ids first; never pair unrelated addressable blocks by position.
  afterIds.forEach((id, index) => {
    if (id === undefined) return;
    const previous = beforeIds.findIndex((candidate, position) => candidate === id && !used.has(position));
    if (previous !== -1) {
      matched.set(index, previous);
      used.add(previous);
    }
  });
  // A legacy container may acquire a new first child. Match any retained descendant,
  // rather than making that insertion look like deletion of the entire container.
  const descendantIds = (node: EditorBlock): Set<string> =>
    new Set([
      ...(typeof node.attrs?.blockId === 'string' ? [node.attrs.blockId] : []),
      ...(node.content ?? []).flatMap(child => [...descendantIds(child)]),
    ]);
  after.forEach((node, index) => {
    if (matched.has(index) || typeof node.attrs?.blockId === 'string') return;
    const ids = descendantIds(node);
    const previous = before.findIndex(
      (candidate, position) =>
        !used.has(position) &&
        typeof candidate.attrs?.blockId !== 'string' &&
        candidate.type === node.type &&
        [...descendantIds(candidate)].some(id => ids.has(id)),
    );
    if (previous !== -1) {
      matched.set(index, previous);
      used.add(previous);
    }
  });
  // Legacy nodes without any ids: exact structure first, then corresponding node type.
  for (const exact of [true, false])
    after.forEach((node, index) => {
      if (matched.has(index) || afterIds[index] !== undefined) return;
      const previous = before.findIndex(
        (candidate, position) =>
          !used.has(position) &&
          beforeIds[position] === undefined &&
          (exact ? serializeVersionBlock(candidate) === serializeVersionBlock(node) : candidate.type === node.type),
      );
      if (previous !== -1) {
        matched.set(index, previous);
        used.add(previous);
      }
    });
  const stable = stablePositions([...matched.entries()].sort(([a], [b]) => a - b).map(([, previous]) => previous));
  const blocks: BlockChange[] = [];
  after.forEach((node, index) => {
    const previous = matched.get(index);
    const old = previous === undefined ? undefined : before[previous];
    const moved = previous !== undefined && !stable.has(previous);
    const kind =
      old === undefined
        ? 'added'
        : serializeVersionBlock(old) !== serializeVersionBlock(node)
          ? 'modified'
          : moved
            ? 'moved'
            : undefined;
    if (kind !== undefined)
      blocks.push({
        kind,
        moved,
        before: old,
        after: node,
        beforePosition: previous === undefined ? undefined : previous + 1,
        afterPosition: index + 1,
      });
  });
  before.forEach((node, index) => {
    if (!used.has(index))
      blocks.push({
        kind: 'removed',
        moved: false,
        before: node,
        after: undefined,
        beforePosition: index + 1,
        afterPosition: undefined,
      });
  });
  const oldAssets = assetReferences(current.content);
  const newAssets = assetReferences(target.content);
  return {
    title: current.title === target.title ? null : { before: current.title, after: target.title },
    blocks,
    assets: {
      added: [...newAssets].filter(([key]) => !oldAssets.has(key)).map(([, value]) => value),
      removed: [...oldAssets].filter(([key]) => !newAssets.has(key)).map(([, value]) => value),
    },
  };
}
