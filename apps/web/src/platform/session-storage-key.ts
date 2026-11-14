export function sessionStorageKey(apiOrigin: string): string {
  return `dontskb:backend:session:v1:${encodeURIComponent(new URL(apiOrigin).origin)}`;
}
