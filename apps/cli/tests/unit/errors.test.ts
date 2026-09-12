import { describe, expect, it } from 'vitest';
import { ChangeJournalError, SdkError } from '@dontskb/sdk';
import { toCliError, EXIT_CODES, CliError } from '../../src/errors.js';
import { LockBusy } from '../../src/session-store.js';
import { resolveLayout, isValidProfileName } from '../../src/paths.js';
import { normalizeBaseUrl } from '../../src/config.js';

describe('error envelope mapping', () => {
  it('maps SDK kinds onto stable codes and exit codes', () => {
    const cases: Array<[SdkError, string, number]> = [
      [new SdkError('session_required', 'Sign in first.'), 'auth_required', EXIT_CODES.auth_required],
      [new SdkError('session_recovery_required', 'Recovery.'), 'auth_required', EXIT_CODES.auth_required],
      [new SdkError('revision_conflict', 'Conflict.'), 'conflict', EXIT_CODES.conflict],
      [new SdkError('unknown_outcome', 'Unclear.'), 'unknown_outcome', EXIT_CODES.unknown_outcome],
      [new SdkError('transport', 'Offline.'), 'network', EXIT_CODES.network],
      [new SdkError('timeout', 'Slow.'), 'network', EXIT_CODES.network],
      [new SdkError('abort', 'Cancel.'), 'canceled', EXIT_CODES.canceled],
      [new SdkError('invalid_input', 'Nope.'), 'usage', EXIT_CODES.usage],
    ];
    for (const [error, code, exitCode] of cases) {
      const mapped = toCliError(error);
      expect(mapped.code).toBe(code);
      expect(mapped.exitCode).toBe(exitCode);
    }
  });
  it('maps HTTP statuses and device approval codes', () => {
    expect(toCliError(new SdkError('http', 'No.', { status: 404, code: 'DOCUMENT_NOT_FOUND' })).code).toBe('not_found');
    expect(toCliError(new SdkError('http', 'No.', { status: 403 })).code).toBe('access_denied');
    expect(toCliError(new SdkError('http', 'Denied.', { status: 400, code: 'ACCESS_DENIED' })).code).toBe(
      'access_denied',
    );
    expect(toCliError(new SdkError('http', 'Expired.', { status: 400, code: 'EXPIRED_TOKEN' })).code).toBe('conflict');
    expect(toCliError(new SdkError('http', 'Slow.', { status: 429, code: 'REQUEST_THROTTLED' })).code).toBe('busy');
  });
  it('maps named and unnamed conflicts onto the same envelope', () => {
    const named = toCliError(
      new SdkError('revision_conflict', 'Conflict.', { status: 409, code: 'DOCUMENT_REVISION_CONFLICT' }),
    );
    const unnamed = toCliError(new SdkError('http', 'Conflict.', { status: 409, code: 'AMBIGUOUS_TARGET' }));
    expect(named.code).toBe('conflict');
    expect(unnamed.code).toBe('conflict');
    expect(named.exitCode).toBe(unnamed.exitCode);
  });
  it('maps lock contention to busy with retry guidance', () => {
    const mapped = toCliError(new LockBusy('/tmp/x.lock'));
    expect(mapped.code).toBe('busy');
    expect(mapped.retryable).toBe(true);
  });
  it('maps local filesystem failures to an actionable local_io error', () => {
    const failure = Object.assign(new Error("EPERM: operation not permitted, chmod '/private/tmp'"), {
      code: 'EPERM',
      path: '/private/tmp',
    });

    expect(toCliError(failure)).toMatchObject({
      code: 'local_io',
      exitCode: 1,
      retryable: false,
      nextAction: expect.stringContaining('different output directory'),
      extra: { path: '/private/tmp', systemCode: 'EPERM' },
    });
  });
  it('preserves whether a journal failure happened before send or after success', () => {
    const beforeSend = toCliError(new ChangeJournalError());
    expect(beforeSend).toMatchObject({
      code: 'journal',
      retryable: true,
      extra: { outcome: 'not_sent' },
    });
    expect(beforeSend.nextAction).toContain('same prepared change');

    const result = {
      document: { id: 'document-id', revision: 4 },
      changedBlockIds: ['block-id'],
      replayed: false,
      preview: false,
    } as never;
    const afterSuccess = toCliError(new ChangeJournalError(result));
    expect(afterSuccess).toMatchObject({
      code: 'journal',
      retryable: false,
      extra: {
        outcome: 'succeeded',
        receipt: { documentId: 'document-id', revision: 4, changedBlockIds: ['block-id'], replayed: false },
      },
    });
    expect(afterSuccess.nextAction).toContain('Do not resend');
  });
  it('passes through CLI errors and wraps unknown values as internal', () => {
    const original = new CliError('usage', 'Bad input');
    expect(toCliError(original)).toBe(original);
    expect(toCliError('boom').code).toBe('internal');
  });
});

describe('profile paths', () => {
  it('resolves XDG directories and honors --config-dir isolation', () => {
    const previousConfig = process.env.XDG_CONFIG_HOME;
    const previousState = process.env.XDG_STATE_HOME;
    process.env.XDG_CONFIG_HOME = '/xdg/config';
    process.env.XDG_STATE_HOME = '/xdg/state';
    try {
      const xdg = resolveLayout();
      expect(xdg.config).toBe('/xdg/config/dontskb/config.json');
      expect(xdg.profile('work').session).toBe('/xdg/state/dontskb/profiles/work/session.json');
      const isolated = resolveLayout('/tmp/isolated');
      expect(isolated.config).toBe('/tmp/isolated/config.json');
      expect(isolated.stateDir).toBe('/tmp/isolated/state');
    } finally {
      if (previousConfig === undefined) delete process.env.XDG_CONFIG_HOME;
      else process.env.XDG_CONFIG_HOME = previousConfig;
      if (previousState === undefined) delete process.env.XDG_STATE_HOME;
      else process.env.XDG_STATE_HOME = previousState;
    }
  });
  it('rejects profile names that could escape the directory', () => {
    for (const name of ['../escape', 'a/b', '.hidden', '', 'x'.repeat(65), '-lead']) {
      expect(isValidProfileName(name)).toBe(false);
    }
    expect(isValidProfileName('work-1')).toBe(true);
    expect(() => resolveLayout().profile('../escape')).toThrow();
  });
});

describe('normalizeBaseUrl', () => {
  it('strips trailing slashes and rejects non-HTTP URLs', () => {
    expect(normalizeBaseUrl('https://kb.example.test/api/v1/')).toBe('https://kb.example.test/api/v1');
    expect(() => normalizeBaseUrl('file:///etc')).toThrow();
    expect(() => normalizeBaseUrl('https://u:p@kb.test')).toThrow();
    expect(() => normalizeBaseUrl('https://kb.test/?x=1')).toThrow();
  });
});
