/** Each operation has an independent durable record. */
export function listModelIntents(key: string): unknown[] {
  const prefix = `${key}:`;
  return Object.keys(localStorage)
    .filter(item => item.startsWith(prefix) && /^[0-9a-f-]{36}$/i.test(item.slice(prefix.length)))
    .map(item => {
      try {
        return JSON.parse(localStorage.getItem(item) ?? 'null');
      } catch {
        return null;
      }
    });
}
export function writeModelIntent(key: string, operationId: string, value: unknown): void {
  const entry = `${key}:${operationId}`;
  const encoded = JSON.stringify(value);
  const existing = localStorage.getItem(entry);
  if (existing) {
    if (JSON.parse(existing)?.body?.operationId !== operationId) throw new Error('Operation intent differs');
    return;
  }
  localStorage.setItem(entry, encoded);
}
export function clearModelIntent(key: string, operationId: string): void {
  const entry = `${key}:${operationId}`;
  const value = localStorage.getItem(entry);
  if (value && JSON.parse(value)?.body?.operationId === operationId) localStorage.removeItem(entry);
}
