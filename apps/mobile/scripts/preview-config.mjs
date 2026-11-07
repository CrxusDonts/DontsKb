function trustedOrigin(value, debug) {
  const url = new URL(value);
  const local = debug && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    (!local && url.protocol !== 'https:') ||
    url.username ||
    url.password ||
    url.origin !== value ||
    url.hostname.includes('*')
  )
    throw new Error(
      'DONTSKB_MOBILE_WEB_ORIGIN must be an HTTPS origin, or an explicit loopback origin in debug builds.',
    );
  return url.origin;
}
/** Public reader origin is build configuration; it never grants credentials to that iframe. */
export function mobilePreviewConfig(csp, env, debug) {
  const origin = trustedOrigin(
    env.DONTSKB_MOBILE_WEB_ORIGIN ?? env.DONTSKB_MOBILE_API_ORIGIN ?? 'https://kb.ddonts.com',
    debug,
  );
  const directives = csp
    .split(';')
    .map(value => value.trim())
    .filter(Boolean);
  const index = directives.findIndex(value => value.startsWith('frame-src '));
  if (index < 0) throw new Error('The base mobile CSP must declare frame-src.');
  const sources = directives[index].split(/\s+/);
  if (!sources.includes(origin)) sources.push(origin);
  directives[index] = sources.join(' ');
  return { app: { security: { csp: directives.join('; ') } } };
}
