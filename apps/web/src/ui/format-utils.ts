const zhTimeHmFormatter = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
});

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

export function truncateText(text: string, maxLength: number, ellipsis = '…'): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1))}${ellipsis}`;
}

export function truncateCodePoints(text: string, maxChars: number, ellipsis = '…'): string {
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  return `${chars.slice(0, maxChars).join('')}${ellipsis}`;
}

export function formatRawJson(value: unknown): string {
  if (typeof value !== 'string') {
    return JSON.stringify(value, null, 2);
  }
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

export function formatLocalTimeHm(iso?: string | null): string | undefined {
  if (!iso) return undefined;
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return undefined;
  return zhTimeHmFormatter.format(new Date(parsed));
}

export function formatLocalDateTime24(value: string | Date, locale?: string): string {
  const date = value instanceof Date ? value : new Date(value);
  return date.toLocaleString(locale, { hour12: false });
}

export function formatCompactTokenCount(n: number): string {
  const safe = Number.isFinite(n) && n > 0 ? n : 0;
  if (safe >= 1_000_000) {
    const m = (safe / 1_000_000).toFixed(1);
    return `${m.endsWith('.0') ? m.slice(0, -2) : m}M`;
  }
  if (safe >= 10_000) return `${Math.round(safe / 1_000)}k`;
  if (safe >= 1_000) {
    const k = (safe / 1_000).toFixed(1);
    return `${k.endsWith('.0') ? k.slice(0, -2) : k}k`;
  }
  return String(Math.round(safe));
}

export function formatContextWindowTokens(tokens: number): string {
  if (tokens >= 1_000_000 && tokens % 1_000_000 === 0) return `${tokens / 1_000_000}M`;
  if (tokens >= 1_000 && tokens % 1_000 === 0) return `${tokens / 1_000}k`;
  return tokens.toLocaleString('en-US');
}

export function formatExecutionDurationMs(durationMillis: number): string | null {
  if (!Number.isFinite(durationMillis) || durationMillis <= 0) return null;
  if (durationMillis < 100) return `${Math.round(durationMillis)}ms`;
  return `${(durationMillis / 1000).toFixed(1)}s`;
}

export function formatStepDurationMs(ms?: number | null): string | null {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 100) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatDelegatedDurationMs(ms?: number | null, options?: { live?: boolean | undefined }): string | null {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return null;
  if (options?.live) {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    if (seconds < 600) return `${seconds}s`;
    return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  }
  if (ms < 100) return `${Math.round(ms)}ms`;
  if (ms < 1000) return `${(ms / 1000).toFixed(1)}s`;
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 600) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function formatCompactDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  if (seconds < 600) return `${seconds.toFixed(1)}s`;
  const totalSeconds = Math.round(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const rem = totalSeconds % 60;
  return `${mins}m ${rem}s`;
}
