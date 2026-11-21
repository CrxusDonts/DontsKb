interface FormatBytesOptions {
  units: readonly [string, string, string];
  precisionThreshold: number;
  stripTrailingZero?: boolean;
  roundKib?: boolean;
}

function formatByteSize(bytes: number, options: FormatBytesOptions): string {
  const safeBytes = Number.isFinite(bytes) && bytes >= 0 ? bytes : 0;
  const [byteUnit, kbUnit, mbUnit] = options.units;
  if (safeBytes < 1024) return `${safeBytes} ${byteUnit}`;
  if (safeBytes < 1024 * 1024) {
    const kb = safeBytes / 1024;
    if (options.roundKib) return `${Math.round(kb)} ${kbUnit}`;
    const formatted = kb >= options.precisionThreshold ? String(Math.round(kb)) : kb.toFixed(1);
    return `${options.stripTrailingZero ? formatted.replace(/\.0$/, '') : formatted} ${kbUnit}`;
  }
  const mb = safeBytes / (1024 * 1024);
  const formatted = mb >= options.precisionThreshold ? String(Math.round(mb)) : mb.toFixed(1);
  return `${options.stripTrailingZero ? formatted.replace(/\.0$/, '') : formatted} ${mbUnit}`;
}

/** 将附件字节数格式化为易读的 B / KB / MB 字符串。 */
export function formatAssetSize(bytes: number): string {
  return formatByteSize(bytes, {
    units: ['B', 'KB', 'MB'],
    precisionThreshold: 10,
    roundKib: true,
  });
}

/** 将技能包字节数格式化为易读的 B / KiB / MiB 字符串。 */
export function formatSkillBytes(bytes: number): string {
  return formatByteSize(bytes, {
    units: ['B', 'KiB', 'MiB'],
    precisionThreshold: 100,
    stripTrailingZero: true,
  });
}
