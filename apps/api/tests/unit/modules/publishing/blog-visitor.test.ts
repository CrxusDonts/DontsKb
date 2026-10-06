import type { Request } from 'express';
import { expect, it } from 'vitest';
import { blogVisitor } from '../../../../src/modules/publishing/interfaces/http/blog-visitor';

const request = (peer: string, visitor: string) =>
  ({ socket: { remoteAddress: peer }, headers: { 'x-dontskb-blog-visitor': visitor } }) as unknown as Request;
it('separates readers behind the internal SSR proxy and keeps health independent', () => {
  expect(blogVisitor(request('::ffff:172.18.0.4', '198.51.100.1')).key).toBe('198.51.100.1');
  expect(blogVisitor(request('::ffff:172.18.0.4', '198.51.100.2')).key).toBe('198.51.100.2');
  expect(blogVisitor(request('172.18.0.4', 'health')).health).toBe(true);
  expect(blogVisitor(request('203.0.113.1', 'health'))).toEqual({ key: '203.0.113.1', health: false });
  expect(blogVisitor(request('172.18.0.4', 'arbitrary-key')).key).toBe('172.18.0.4');
});
