import { normalizeBaseUrl } from '@dontskb/sdk';

export function normalizeServer(value: string): string {
  try {
    const normalized = normalizeBaseUrl(value);
    const url = new URL(normalized);
    const loopback =
      url.hostname === 'localhost' || url.hostname === '[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(url.hostname);
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) || normalized !== url.origin)
      throw new Error();
    return url.origin;
  } catch {
    throw new Error('INVALID_SERVER');
  }
}
export const serverPermission = (server: string) => ({ origins: [`${normalizeServer(server)}/*`] });
export function verificationUrl(value: string, server: string): string {
  try {
    const url = new URL(value);
    if (
      url.origin !== normalizeServer(server) ||
      url.username ||
      url.password ||
      url.hash ||
      url.pathname !== '/authorize-device'
    )
      throw new Error();
    // 浏览器 URL 只允许包含用户确认码，不能放设备码或访问凭据。
    if ([...url.searchParams.keys()].some(key => key !== 'user_code')) throw new Error();
    return url.href;
  } catch {
    throw new Error('INVALID_VERIFICATION_URL');
  }
}
