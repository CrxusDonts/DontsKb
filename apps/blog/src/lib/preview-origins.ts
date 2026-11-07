const nativeOrigins = new Set(['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost']);
/** Exact parent origins configured by the deployment, never inferred from incoming messages. */
export function trustedPreviewOrigins(env: { APP_ORIGINS?: string; APP_ORIGIN?: string }): string[] {
  const values = (env.APP_ORIGINS ?? env.APP_ORIGIN ?? 'http://localhost:5173').split(/[\s,]+/).filter(Boolean);
  if (!values.length) throw new Error('APP_ORIGINS must contain an explicit trusted application origin.');
  return [
    ...new Set(
      values.map(value => {
        if (nativeOrigins.has(value)) return value;
        const url = new URL(value);
        if (
          !['http:', 'https:'].includes(url.protocol) ||
          url.username ||
          url.password ||
          url.origin !== value ||
          url.hostname.includes('*')
        )
          throw new Error('Invalid trusted preview parent origin.');
        return url.origin;
      }),
    ),
  ];
}
