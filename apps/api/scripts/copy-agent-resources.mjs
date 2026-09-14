import { cp, mkdir } from 'node:fs/promises';

await mkdir(new URL('../dist/modules/agent/resources', import.meta.url), { recursive: true });
await cp(
  new URL('../src/modules/agent/resources', import.meta.url),
  new URL('../dist/modules/agent/resources', import.meta.url),
  {
    recursive: true,
    force: true,
  },
);
