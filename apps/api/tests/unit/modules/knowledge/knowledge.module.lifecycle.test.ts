import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DatabaseModule } from '../../../../src/db/database.module';
import { DATABASE_CLIENT } from '../../../../src/db/database.tokens';

describe('DatabaseModule lifecycle', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
  });

  it('closes its database client when the Nest application shuts down', async () => {
    const databaseClient = {
      db: {} as never,
      close: vi.fn(async () => undefined),
    };
    const module = await Test.createTestingModule({ imports: [DatabaseModule] })
      .overrideProvider(DATABASE_CLIENT)
      .useValue(databaseClient)
      .compile();
    app = module.createNestApplication();
    await app.init();

    await app.close();
    app = undefined;

    expect(databaseClient.close).toHaveBeenCalledOnce();
  });
});
