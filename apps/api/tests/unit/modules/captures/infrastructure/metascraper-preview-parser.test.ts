import { describe, expect, it } from 'vitest';
import { MetascraperPreviewParser } from '../../../../../src/modules/captures/infrastructure/metascraper-preview-parser';

const parser = new MetascraperPreviewParser();
const base = 'https://example.com/article';
const html = '<title>HTML title</title><meta name="description" content="HTML description">';
const json =
  '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","headline":"JSON title","description":"JSON description","publisher":{"name":"JSON Publisher"},"image":"/json.jpg"}</script>';
const twitter =
  '<meta name="twitter:title" content="Twitter title"><meta name="twitter:description" content="Twitter description"><meta name="twitter:image" content="/twitter.jpg">';
const og =
  '<meta property="og:title" content="OG title"><meta property="og:description" content="OG description"><meta property="og:site_name" content="OG Publisher"><meta property="og:image" content="/og.jpg"><meta property="og:url" content="/canonical">';
describe('MetascraperPreviewParser', () => {
  it.each([
    [html + json + twitter + og, 'OG title', 'OG description', 'https://example.com/og.jpg'],
    [html + json + twitter, 'Twitter title', 'Twitter description', 'https://example.com/twitter.jpg'],
    [html + json, 'JSON title', 'JSON description', 'https://example.com/json.jpg'],
    [html, 'HTML title', 'HTML description', null],
  ])('respects OG, Twitter, JSON-LD, HTML precedence', async (markup, title, description, imageUrl) => {
    expect(await parser.parse(markup!, base)).toMatchObject({ title, description, imageUrl });
  });
  it('prefers OG publisher and resolves canonical metadata without fetching it', async () => {
    expect(await parser.parse(html + json + og, base)).toMatchObject({
      siteName: 'OG Publisher',
      canonicalUrl: 'https://example.com/canonical',
    });
  });
  it('tolerates malformed JSON-LD and decodes entities to plain text', async () => {
    expect(
      await parser.parse('<script type="application/ld+json">invalid</script><title>Hello &amp; 中文</title>', base),
    ).toMatchObject({ title: 'Hello & 中文' });
  });
  it('returns null fields for an empty document except the canonical source fallback', async () => {
    expect(await parser.parse('', base)).toEqual({
      title: null,
      description: null,
      siteName: null,
      imageUrl: null,
      canonicalUrl: base,
    });
  });
  it('drops credentials and non-web schemes in metadata URLs', async () => {
    const result = await parser.parse(
      '<meta property="og:image" content="http://user:pass@example.com/a.jpg"><meta property="og:url" content="javascript:alert(1)">',
      base,
    );
    expect(result.imageUrl).toBe('http://example.com/a.jpg');
    expect(result.canonicalUrl).toBe(base);
  });
  it('bounds and cleans text before database persistence', async () => {
    const result = await parser.parse(
      `<meta property="og:title" content="${'文'.repeat(1000)}"><meta property="og:description" content="${'文'.repeat(5000)}">`,
      base,
    );
    expect([...result.title!]).toHaveLength(300);
    expect([...result.description!]).toHaveLength(2000);
  });
});
