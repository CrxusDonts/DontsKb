import type { BackendComponents } from '@dontskb/api-client';

export type BlogPostSummary = Omit<BackendComponents['schemas']['PublicBlogSummary'], 'cover'> & {
  cover: string | null;
};

export type BlogSearchPage = {
  items: BlogPostSummary[];
  total: number;
  page: number;
  pageSize: number;
};

export function parseBlogSearchEnvelope(envelope: unknown, expectedPage: number): BlogSearchPage {
  if (
    typeof envelope !== 'object' ||
    envelope === null ||
    Array.isArray(envelope) ||
    !('code' in envelope) ||
    envelope.code !== 'success' ||
    !('data' in envelope)
  ) {
    throw new Error('Invalid search response');
  }
  const data = envelope.data as Partial<BlogSearchPage> | null | undefined;
  if (
    typeof data !== 'object' ||
    data === null ||
    Array.isArray(data) ||
    !Array.isArray(data.items) ||
    !Number.isFinite(data.total) ||
    (data.total as number) < 0 ||
    data.page !== expectedPage ||
    !Number.isFinite(data.pageSize) ||
    (data.pageSize as number) <= 0
  ) {
    throw new Error('Invalid search response');
  }
  return data as BlogSearchPage;
}
