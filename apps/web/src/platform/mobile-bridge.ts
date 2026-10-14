export interface MobileConfig {
  bridgeVersion: 1;
  apiOrigin: string;
  version: string;
  allowLocalHttp?: boolean;
}

export function assertMobileConfig(value: unknown): asserts value is MobileConfig {
  if (
    !value ||
    typeof value !== 'object' ||
    !('bridgeVersion' in value) ||
    value.bridgeVersion !== 1 ||
    !('apiOrigin' in value) ||
    typeof value.apiOrigin !== 'string' ||
    !('version' in value) ||
    typeof value.version !== 'string'
  ) {
    throw new Error('Android 客户端版本不兼容，请安装新版客户端。');
  }
  const url = new URL(value.apiOrigin);
  const local =
    'allowLocalHttp' in value &&
    value.allowLocalHttp === true &&
    url.protocol === 'http:' &&
    ['127.0.0.1', 'localhost'].includes(url.hostname) &&
    url.port === '30380';
  if ((!local && url.protocol !== 'https:') || url.username || url.password || url.origin !== value.apiOrigin) {
    throw new Error('Android 客户端服务地址无效。');
  }
}

export function mobileLinkTarget(
  value: string,
  apiOrigin: string,
  localOrigin: string,
): { kind: 'internal' | 'external'; href: string } | null {
  try {
    const url = new URL(value, localOrigin);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    if (url.origin === apiOrigin || url.origin === localOrigin) {
      return { kind: 'internal', href: `${url.pathname}${url.search}${url.hash}` };
    }
    return { kind: 'external', href: url.href };
  } catch {
    return null;
  }
}

export function isAndroidRuntime(): boolean {
  return /Android/i.test(navigator.userAgent);
}
