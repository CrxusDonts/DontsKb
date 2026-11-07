export interface DesktopBridgeConfig {
  bridgeVersion: 1;
  apiOrigin: string;
  updatesEnabled: boolean;
  allowLocalHttp: boolean;
}
export class UnsupportedDesktopBridgeError extends Error {
  constructor() {
    super('客户端版本与当前界面不兼容，请更新客户端后重试。');
  }
}
export function assertCompatibleBridge(config: unknown): asserts config is DesktopBridgeConfig {
  if (!config || typeof config !== 'object') throw new UnsupportedDesktopBridgeError();
  const value = config as Partial<DesktopBridgeConfig>;
  if (
    value.bridgeVersion !== 1 ||
    typeof value.apiOrigin !== 'string' ||
    typeof value.updatesEnabled !== 'boolean' ||
    typeof value.allowLocalHttp !== 'boolean'
  )
    throw new UnsupportedDesktopBridgeError();
  try {
    const url = new URL(value.apiOrigin);
    const validLocal =
      value.allowLocalHttp &&
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      url.port === '8080';
    if (
      (url.protocol !== 'https:' && !validLocal) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    )
      throw new Error('origin');
  } catch {
    throw new UnsupportedDesktopBridgeError();
  }
}
