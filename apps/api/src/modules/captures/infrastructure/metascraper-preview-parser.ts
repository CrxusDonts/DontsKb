import metascraper, { type Rules, type RulesOptions } from 'metascraper';
import description from 'metascraper-description';
import image from 'metascraper-image';
import publisher from 'metascraper-publisher';
import title from 'metascraper-title';
import url from 'metascraper-url';
import type { ParsedPreview, PreviewParser } from '../application/capture-preview-ports';

function ordered(bundle: Rules, field: string, positions: number[]): Rules {
  const rules = bundle[field];
  if (!Array.isArray(rules)) throw new Error('Unexpected metascraper rule bundle');
  return { [field]: positions.map(index => rules[index]!) };
}
function webUrl(value: string | undefined, base: string): string | null {
  if (!value) return null;
  try {
    const target = new URL(value, base);
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) return null;
    return target.href;
  } catch {
    return null;
  }
}
function text(value: string | undefined, max: number): string | null {
  const clean = value?.replace(/[\u0000-\u001f\u007f]/gu, ' ').trim();
  return clean ? Array.from(clean).slice(0, max).join('') : null;
}
const jsonUrl: RulesOptions = ({ htmlDom }) => {
  for (const element of htmlDom('script[type="application/ld+json"]').toArray()) {
    try {
      const parsed: unknown = JSON.parse(htmlDom(element).text());
      const items: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (item && typeof item === 'object' && 'url' in item && typeof item.url === 'string') return item.url;
      }
    } catch {
      /* Malformed publisher metadata is ignored. */
    }
  }
  return null;
};
export class MetascraperPreviewParser implements PreviewParser {
  // Pinned 5.56.2 rule order: OG -> Twitter -> JSON-LD -> ordinary HTML.
  // Keep these indices covered by conflicting-source fixtures when upgrading the dependency.
  private readonly scrape = metascraper([
    ordered(title(), 'title', [0, 1, 3, 2]),
    ordered(description(), 'description', [0, 1, 5, 4, 2, 3]),
    ordered(publisher(), 'publisher', [1, 6, 7, 8, 0, 2, 3, 4, 5]),
    ordered(image(), 'image', [0, 1, 2, 3, 4, 6, 7, 8, 5]),
    { url: [...(url().url as RulesOptions[]).slice(0, 2), jsonUrl, ...(url().url as RulesOptions[]).slice(2)] },
  ]);
  async parse(html: string, sourceUrl: string): Promise<ParsedPreview> {
    const metadata = await this.scrape({
      html,
      url: sourceUrl,
      validate: (value, options) => !['image', 'url'].includes(options.propName) || webUrl(value, sourceUrl) !== null,
    });
    return {
      title: text(metadata.title, 300),
      description: text(metadata.description, 2000),
      siteName: text(metadata.publisher, 200),
      imageUrl: webUrl(metadata.image, sourceUrl),
      canonicalUrl: webUrl(metadata.url, sourceUrl),
    };
  }
}
