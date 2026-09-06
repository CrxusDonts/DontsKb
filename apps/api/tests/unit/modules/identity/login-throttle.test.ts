import { describe, expect, it } from 'vitest';
import { LoginThrottle } from '../../../../src/modules/identity/infrastructure/login-throttle';

describe('login throttle', () => {
  it('limits normalized accounts independently from connection sources', () => {
    const throttle = new LoginThrottle();
    for (let n = 0; n < 5; n++) throttle.consume(' OWNER@EXAMPLE.TEST ', `source-${n}`, 0);
    expect(() => throttle.consume('owner@example.test', 'new-source', 0)).toThrow('Too many login attempts');
    expect(() => throttle.consume('other@example.test', 'new-source', 0)).not.toThrow();
  });
  it('limits one source even when account names change and expires the window', () => {
    const throttle = new LoginThrottle();
    for (let n = 0; n < 30; n++) throttle.consume(`owner${n}@example.test`, 'source', 0);
    expect(() => throttle.consume('fresh@example.test', 'source', 0)).toThrow('Too many login attempts');
    expect(() => throttle.consume('fresh@example.test', 'source', 60_000)).not.toThrow();
  });
  it('fails closed at capacity until entries expire, without evicting protected accounts', () => {
    const throttle = new LoginThrottle(4);
    throttle.consume('a@example.test', 'a', 0);
    throttle.consume('b@example.test', 'b', 0);
    expect(() => throttle.consume('c@example.test', 'c', 0)).toThrow('Too many login attempts');
    expect(() => throttle.consume('c@example.test', 'c', 60_000)).not.toThrow();
  });
});
