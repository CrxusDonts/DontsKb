// A few .ts integration tests explicitly opt into jsdom with @vitest-environment.
if (typeof window !== 'undefined') await import('./setup');
export {};
