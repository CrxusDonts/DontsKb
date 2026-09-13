import { vi } from 'vitest';
export function area() {
  const data: Record<string, unknown> = {};
  return {
    data,
    get: vi.fn(async (key: string) => structuredClone({ [key]: data[key] })),
    set: vi.fn(async (values: Record<string, unknown>) => {
      Object.assign(data, structuredClone(values));
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const key of typeof keys === 'string' ? [keys] : keys) delete data[key];
    }),
    setAccessLevel: vi.fn(async () => {}),
  };
}
export function locks() {
  const tails = new Map<string, Promise<unknown>>();
  return async <T>(name: string, action: () => Promise<T>): Promise<T> => {
    const result = (tails.get(name) ?? Promise.resolve()).then(action);
    tails.set(
      name,
      result.catch(() => {}),
    );
    return result;
  };
}
