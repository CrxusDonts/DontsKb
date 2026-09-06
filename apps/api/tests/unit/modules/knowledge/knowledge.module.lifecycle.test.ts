import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DATABASE_CLIENT, KnowledgeModule } from '../../../../src/modules/knowledge/knowledge.module';

describe('KnowledgeModule database lifecycle', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
  });

  it('closes its database client when the Nest application shuts down', async () => {
    const databaseClient = {
      db: {} as never,
      close: vi.fn(async () => undefined),
    };
    const module = await Test.createTestingModule({ imports: [KnowledgeModule] })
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
