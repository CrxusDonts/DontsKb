const MATERIAL_LINK_PREFIX = 'dontskb-material:';

const FENCE_OPEN_RE = /^[ \t]{0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE_RE = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/;
const REF_DEF_LINE_RE = /^[ \t]{0,3}\[([^\]]+)\]:[ \t]*<?dontskb-material:([^\s>]+)>?[ \t]*$/i;
const ANY_MATERIAL_LINK_RE = /\[((?:[^\]\\]|\\.)*)\](?:\(\s*<?dontskb-material:([^\s)>]+)>?[^)]*\)|\[([^\]]*)\])?/gi;
const LEADING_MATERIAL_LINK_RE =
  /^(\*\*|__|\*|_)?\[((?:[^\]\\]|\\.)*)\](?:\(\s*<?dontskb-material:([^\s)>]+)>?[^)]*\)|\[([^\]]*)\])?/i;
const LIST_PREFIX_RE = /^([ \t]*(?:[-*+]|\d+[.)])[ \t]+)/;
const HR_LINE_RE = /^[ \t]*(?:---+|\*\*\*+|___+)[ \t]*$/;
const GENERIC_CITATION_LABEL_RE =
  /^(?:\[?\d+\]?|来源\s*\d*|依据\s*\d*|引用\s*\d*|参考\s*\d*|材料\s*\d*|source\s*\d*|ref\s*\d*|citation\s*\d*)$/i;

const REFERENCE_SECTION_HEADERS = new Set([
  '参考依据',
  '参考来源',
  '参考资料',
  '参考文献',
  '引用来源',
  '引用依据',
  '引用资料',
  '资料来源',
  '信息来源',
  '本文来源',
  '相关来源',
  '来源',
  'references',
  'reference',
  'sources',
  'source',
  'citations',
  'citation',
]);

function normalizeRefKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function unescapeMarkdownLabel(raw: string): string {
  return raw.replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1');
}

function escapeSafeInlineTitle(title: string): string {
  return title.includes('](') ? title.replaceAll('[', '\\[').replaceAll(']', '\\]') : title;
}

function computeFencedLineMask(lines: readonly string[]): boolean[] {
  const mask = new Array<boolean>(lines.length).fill(false);
  let fenceChar = '';
  let fenceLen = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!fenceChar) {
      const match = FENCE_OPEN_RE.exec(line);
      if (match) {
        const marker = match[1]!;
        const afterMarker = line.slice(match[0].length);
        if (!(marker[0] === '`' && afterMarker.includes('`'))) {
          fenceChar = marker[0]!;
          fenceLen = marker.length;
          mask[i] = true;
        }
      }
    } else {
      mask[i] = true;
      const close = FENCE_CLOSE_RE.exec(line);
      if (close && close[1]![0] === fenceChar && close[1]!.length >= fenceLen) {
        fenceChar = '';
        fenceLen = 0;
      }
    }
  }
  return mask;
}

function isReferenceSectionHeader(line: string): boolean {
  let s = line.trim();
  if (!s) return false;
  s = s.replace(/^#{1,6}[ \t]+/, '').trim();
  let changed = true;
  while (changed && s.length > 0) {
    changed = false;
    const withoutColon = s.replace(/[:：]\s*$/, '').trim();
    if (withoutColon !== s) {
      s = withoutColon;
      changed = true;
    }
    const emph = /^(\*\*|__|\*|_)(.+)\1$/.exec(s);
    if (emph) {
      s = emph[2]!.trim();
      changed = true;
    }
  }
  return REFERENCE_SECTION_HEADERS.has(s.toLowerCase());
}

function resolveMaterialLinkId(
  text: string,
  matchEnd: number,
  label: string,
  inlineId: string | undefined,
  refLabel: string | undefined,
  refDefs: ReadonlyMap<string, string>,
): string | undefined {
  if (inlineId !== undefined) return inlineId.trim();
  if (refLabel !== undefined) {
    const lookup = normalizeRefKey(refLabel.trim() || label);
    return refDefs.get(lookup);
  }
  if (refDefs.size > 0) {
    const nextChar = text[matchEnd];
    if (nextChar !== '(' && nextChar !== '[' && nextChar !== ':') {
      return refDefs.get(normalizeRefKey(label));
    }
  }
  return undefined;
}

function isPureVerifiedMaterialLine(
  line: string,
  refDefs: ReadonlyMap<string, string>,
  verifiedTitles: ReadonlyMap<string, string>,
): boolean {
  const rest = line.replace(LIST_PREFIX_RE, '').trim();
  if (!rest) return false;
  let remaining = '';
  let cursor = 0;
  let verifiedCount = 0;
  ANY_MATERIAL_LINK_RE.lastIndex = 0;
  for (let match = ANY_MATERIAL_LINK_RE.exec(rest); match !== null; match = ANY_MATERIAL_LINK_RE.exec(rest)) {
    remaining += rest.slice(cursor, match.index);
    const label = match[1] ?? '';
    const id = resolveMaterialLinkId(rest, ANY_MATERIAL_LINK_RE.lastIndex, label, match[2], match[3], refDefs);
    if (id && verifiedTitles.has(id)) {
      verifiedCount++;
    } else {
      remaining += match[0];
    }
    cursor = ANY_MATERIAL_LINK_RE.lastIndex;
  }
  remaining += rest.slice(cursor);
  if (verifiedCount === 0) return false;
  const leftover = remaining.replace(/[*_·,，、;；.。|/()（）\s]+/g, '');
  return leftover.length === 0;
}

function upgradeLeadingMaterialLink(
  body: string,
  refDefs: ReadonlyMap<string, string>,
  verifiedTitles: ReadonlyMap<string, string>,
): { upgraded: string; trailingEmpty: boolean } | null {
  const match = LEADING_MATERIAL_LINK_RE.exec(body);
  if (!match) return null;
  const emph = match[1] ?? '';
  const label = match[2] ?? '';
  const id = resolveMaterialLinkId(body, match[0].length, label, match[3], match[4], refDefs);
  if (!id || !verifiedTitles.has(id)) return null;

  let afterIndex = match[0].length;
  let emphClose = '';
  if (emph) {
    if (!body.startsWith(emph, afterIndex)) return null;
    emphClose = emph;
    afterIndex += emph.length;
  }
  const rest = body.slice(afterIndex);
  const unescapedLabel = unescapeMarkdownLabel(label).trim();
  const useFallbackTitle = !unescapedLabel || GENERIC_CITATION_LABEL_RE.test(unescapedLabel);
  const visibleTitle = useFallbackTitle ? escapeSafeInlineTitle(verifiedTitles.get(id)!) : unescapedLabel;
  if (!visibleTitle) return null;
  const safeLinkLabel = label.trim() || '来源';
  return {
    upgraded: `${emph}${visibleTitle}${emphClose}[${safeLinkLabel}](${MATERIAL_LINK_PREFIX}${id})${rest}`,
    trailingEmpty: rest.trim().length === 0,
  };
}

/**
 * Normalizes assistant Markdown for display without changing citation numbering:
 * 1. Deduplicates a redundant trailing pure-link "参考依据 / 参考来源" list when
 *    the verified Sources tray is rendered right below the answer.
 * 2. Preserves a readable title ahead of list-leading or standalone verified
 *    material links so they never collapse into bare `• [1]` items.
 */
export function normalizeAgentCitationMarkdown(
  markdown: string,
  verifiedTitles: ReadonlyMap<string, string>,
  options?: { stripTrailingReferenceSection?: boolean },
): string {
  if (!markdown || verifiedTitles.size === 0) return markdown;
  const lines = markdown.split(/\r?\n/);
  let inFence = computeFencedLineMask(lines);
  const refDefs = new Map<string, string>();
  for (let i = 0; i < lines.length; i++) {
    if (inFence[i]) continue;
    const match = REF_DEF_LINE_RE.exec(lines[i]!);
    if (match) {
      const key = normalizeRefKey(match[1]!);
      if (!refDefs.has(key)) refDefs.set(key, match[2]!.trim());
    }
  }
  if (!markdown.toLowerCase().includes(MATERIAL_LINK_PREFIX) && refDefs.size === 0) {
    return markdown;
  }

  let workingLines = [...lines];
  if (options?.stripTrailingReferenceSection !== false) {
    const preservedDefs: string[] = [];
    let i = workingLines.length - 1;
    while (i >= 0 && !inFence[i]) {
      const line = workingLines[i]!;
      if (!line.trim()) {
        i--;
        continue;
      }
      if (REF_DEF_LINE_RE.test(line)) {
        preservedDefs.push(line);
        i--;
        continue;
      }
      break;
    }

    let pureItemCount = 0;
    while (i >= 0 && !inFence[i]) {
      const line = workingLines[i]!;
      if (!line.trim()) {
        i--;
        continue;
      }
      if (REF_DEF_LINE_RE.test(line)) {
        preservedDefs.push(line);
        i--;
        continue;
      }
      if (isPureVerifiedMaterialLine(line, refDefs, verifiedTitles)) {
        pureItemCount++;
        i--;
        continue;
      }
      break;
    }

    if (pureItemCount > 0 && i >= 0 && !inFence[i] && isReferenceSectionHeader(workingLines[i]!)) {
      let cut = i - 1;
      while (cut >= 0 && !workingLines[cut]!.trim()) cut--;
      if (cut >= 0 && !inFence[cut] && HR_LINE_RE.test(workingLines[cut]!)) {
        cut--;
        while (cut >= 0 && !workingLines[cut]!.trim()) cut--;
      }
      const prefixLines = cut >= 0 ? workingLines.slice(0, cut + 1) : [];
      const hasVisibleBody = prefixLines.some(line => line.trim().length > 0 && !REF_DEF_LINE_RE.test(line));
      if (hasVisibleBody) {
        workingLines = preservedDefs.length > 0 ? [...prefixLines, '', ...preservedDefs.reverse()] : prefixLines;
        inFence = computeFencedLineMask(workingLines);
      }
    }
  }

  for (let i = 0; i < workingLines.length; i++) {
    if (inFence[i]) continue;
    const line = workingLines[i]!;
    if (!line.trim() || REF_DEF_LINE_RE.test(line)) continue;
    const listMatch = LIST_PREFIX_RE.exec(line);
    if (listMatch) {
      const prefix = listMatch[1]!;
      const upgraded = upgradeLeadingMaterialLink(line.slice(prefix.length), refDefs, verifiedTitles);
      if (upgraded) {
        workingLines[i] = `${prefix}${upgraded.upgraded}`;
      }
      continue;
    }
    const leadingIndent = /^[ \t]*/.exec(line)?.[0] ?? '';
    const trimmed = line.slice(leadingIndent.length);
    const upgraded = upgradeLeadingMaterialLink(trimmed, refDefs, verifiedTitles);
    if (upgraded?.trailingEmpty) {
      workingLines[i] = `${leadingIndent}${upgraded.upgraded}`;
    }
  }

  return workingLines.join('\n');
}
