import { Logger } from '@nestjs/common';
import { expect, it, vi } from 'vitest';
import type { DatabaseClient } from '../../../../../src/db/client';
import { CaptureSourceHostnameReadiness } from '../../../../../src/modules/search/infrastructure/capture-source-hostname-projection';
import { HealthController } from '../../../../../src/health.controller';
import type { DatabaseConnection } from '../../../../../src/db/database-connection';

it('shares pending verification, caches success, and fails closed with retry after database or pending-row failures', async () => {
  let resolve!: (rows: { id: string }[]) => void;
  const limit = vi
    .fn()
    .mockRejectedValueOnce(new Error('database offline'))
    .mockResolvedValueOnce([{ id: 'legacy' }])
    .mockImplementationOnce(
      () =>
        new Promise<{ id: string }[]>(done => {
          resolve = done;
        }),
    );
  const db = { select: () => ({ from: () => ({ where: () => ({ limit }) }) }) } as unknown as DatabaseClient;
  const ready = new CaptureSourceHostnameReadiness(db);
  await expect(ready.ensure()).rejects.toThrow('not verified');
  await expect(ready.ensure()).rejects.toThrow('not verified');
  const first = ready.ensure();
  const second = ready.ensure();
  expect(second).toBe(first);
  resolve([]);
  await Promise.all([first, second]);
  await ready.ensure();
  expect(limit).toHaveBeenCalledTimes(3);
});

it('keeps liveness independent of database availability and refuses readiness before hostname verification', async () => {
  const ensure = vi.fn().mockRejectedValueOnce(new Error('pending')).mockResolvedValue(undefined);
  const execute = vi.fn().mockResolvedValue([]);
  const controller = new HealthController(
    { db: { execute } } as unknown as DatabaseConnection,
    { ensure } as unknown as CaptureSourceHostnameReadiness,
  );
  expect(controller.live()).toEqual({ status: 'ok' });
  expect(execute).not.toHaveBeenCalled();
  const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  try {
    await expect(controller.ready()).rejects.toMatchObject({ status: 503 });
  } finally {
    log.mockRestore();
  }
  await expect(controller.ready()).resolves.toEqual({ status: 'ok' });
});
