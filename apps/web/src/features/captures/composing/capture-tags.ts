const HEX_COLOR = /^([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/u;
const DIGITS_ONLY = /^\d+$/u;
const TRAILING_PUNCT = /[.,;:!?，。；：！？()（）[\]【】"'`~<>《》、]+$/u;
const INLINE_TAG =
  /(?:^|[\s、，。；：！？,;!()（）[\]【】])#([^\s#\\/.,;:!?，。；：！？()（）[\]【】"'`~<>《》、]{1,64})/gu;

export function normalizeTagInput(raw: string): string | null {
  const cleaned = raw.trim().replace(/^#+/u, '').replace(TRAILING_PUNCT, '').trim();
  if (!cleaned) return null;
  if ([...cleaned].length > 50) return null;
  if (/[\s\p{Cc}]/u.test(cleaned)) return null;
  return cleaned;
}

/** 非破坏性提取正文中的 #标签（跳过 URL 锚点、纯色值与纯数字），绝不修改原文。 */
export function extractInlineTags(rawText: string): string[] {
  const seen = new Map<string, string>();
  for (const match of rawText.matchAll(INLINE_TAG)) {
    const token = match[1];
    if (!token) continue;
    const normalized = normalizeTagInput(token);
    if (!normalized) continue;
    if (HEX_COLOR.test(normalized) || DIGITS_ONLY.test(normalized)) continue;
    const key = normalized.toLocaleLowerCase();
    if (!seen.has(key)) seen.set(key, normalized);
    if (seen.size >= 20) break;
  }
  return [...seen.values()];
}

export function mergeCaptureTags(
  inlineTags: readonly string[],
  dismissedTags: readonly string[] = [],
  manualTags: readonly string[] = [],
): string[] {
  const dismissed = new Set(dismissedTags.map(tag => tag.toLocaleLowerCase()));
  const merged = new Map<string, string>();
  for (const tag of manualTags) {
    const normalized = normalizeTagInput(tag);
    if (!normalized) continue;
    const key = normalized.toLocaleLowerCase();
    if (!merged.has(key)) merged.set(key, normalized);
    if (merged.size >= 20) return [...merged.values()];
  }
  for (const tag of inlineTags) {
    const normalized = normalizeTagInput(tag);
    if (!normalized) continue;
    const key = normalized.toLocaleLowerCase();
    if (dismissed.has(key) || merged.has(key)) continue;
    merged.set(key, normalized);
    if (merged.size >= 20) break;
  }
  return [...merged.values()];
}
