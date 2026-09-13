export function normalizeServer(value: string): string {
  try {
    const url = new URL(value.trim());
    const loopback =
      url.hostname === 'localhost' || url.hostname === '[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(url.hostname);
    if (
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/'
    )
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
    // Only the human confirmation code belongs in a browser URL, never device/access/refresh credentials.
    if ([...url.searchParams.keys()].some(key => key !== 'user_code')) throw new Error();
    return url.href;
  } catch {
    throw new Error('INVALID_VERIFICATION_URL');
  }
}
