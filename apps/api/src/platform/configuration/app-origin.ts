export function resolveAuthOrigin(
  environment: Readonly<{
    nodeEnv: string | undefined;
    appOrigin: string | undefined;
  }>,
): string {
  const configuredOrigin = environment.appOrigin;
  if (configuredOrigin === undefined) {
    if (environment.nodeEnv === 'production') {
      throw new Error('APP_ORIGIN is required in production.');
    }
    return 'http://localhost:3000';
  }

  let url: URL;
  try {
    url = new URL(configuredOrigin);
  } catch {
    throw new Error('APP_ORIGIN must be an absolute HTTP(S) URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('APP_ORIGIN must be an absolute HTTP(S) URL.');
  }
  return url.origin;
}
