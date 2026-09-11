import { describe, expect, it, vi } from 'vitest';
import { preflightDatabase, runPreflight } from '../../../scripts/preflight-database';

const ready = {
  server_version_num: '160010',
  public_writable: true,
  migration_schema_writable: true,
  migration_ledger_writable: true,
  owns_tables: true,
  extension_ready: true,
};

describe('database deployment preflight', () => {
  it('accepts the expected major with all migration prerequisites available', async () => {
    const client = { query: vi.fn().mockResolvedValue({ rows: [ready] }) };
    await expect(preflightDatabase(client, '16')).resolves.toEqual({ major: 16 });
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it.each([
    'public_writable',
    'migration_schema_writable',
    'migration_ledger_writable',
    'owns_tables',
    'extension_ready',
  ])('refuses a database missing %s', async field => {
    const client = { query: async () => ({ rows: [{ ...ready, [field]: false }] }) };
    await expect(preflightDatabase(client, '16')).rejects.toThrow();
  });

  it('rejects a client/server major mismatch before backup or migration', async () => {
    const client = { query: async () => ({ rows: [{ ...ready, server_version_num: '170011' }] }) };
    await expect(preflightDatabase(client, '16')).rejects.toThrow('POSTGRES_MAJOR_VERSION');
  });

  it('closes failed connections and never prints driver errors containing credentials', async () => {
    const end = vi.fn(async () => undefined);
    const log = vi.fn();
    const error = vi.fn();
    class FailingClient {
      query = async () => ({ rows: [ready] });
      connect = async () => {
        throw new Error('postgresql://owner:secret@private-host/db');
      };
      end = end;
    }
    const result = await runPreflight(
      { DATABASE_URL: 'postgresql://owner:secret@private-host/db', POSTGRES_MAJOR_VERSION: '16' },
      { createClient: () => new FailingClient(), log, error },
    );
    expect(result).toBe(1);
    expect(end).toHaveBeenCalledOnce();
    expect(log).not.toHaveBeenCalled();
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/owner|secret|private-host/);
  });
});
