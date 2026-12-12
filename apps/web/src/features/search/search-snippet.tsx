import { Fragment } from 'react';

interface SearchSnippetProps {
  text: string;
  query: string;
  compact?: boolean;
}

interface NormalizedText {
  value: string;
  starts: number[];
  ends: number[];
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function normalizeWithSourceOffsets(text: string): NormalizedText {
  let value = '';
  const starts: number[] = [];
  const ends: number[] = [];

  for (const { segment, index: start } of segmenter.segment(text)) {
    const end = start + segment.length;
    const normalizedSegment = segment.normalize('NFKC').toLocaleLowerCase();
    value += normalizedSegment;
    for (let index = 0; index < normalizedSegment.length; index += 1) {
      starts.push(start);
      ends.push(end);
    }
  }

  return { value, starts, ends };
}

function matchRanges(text: string, query: string): Array<{ start: number; end: number }> {
  const normalizedQuery = query.trim().normalize('NFKC').toLocaleLowerCase();
  if (normalizedQuery.length === 0) {
    return [];
  }
  const normalizedText = normalizeWithSourceOffsets(text);
  const ranges: Array<{ start: number; end: number }> = [];
  let offset = 0;

  while (offset < normalizedText.value.length) {
    const match = normalizedText.value.indexOf(normalizedQuery, offset);
    if (match < 0) {
      break;
    }
    const start = normalizedText.starts[match];
    const end = normalizedText.ends[match + normalizedQuery.length - 1];
    if (start !== undefined && end !== undefined) {
      const previous = ranges.at(-1);
      if (previous === undefined || start >= previous.end) {
        ranges.push({ start, end });
      }
    }
    offset = match + normalizedQuery.length;
  }

  return ranges;
}

export function SearchSnippet({ text, query, compact }: SearchSnippetProps) {
  const ranges = matchRanges(text, query);
  if (ranges.length === 0) {
    return text;
  }

  let offset = 0;
  return ranges.map((range, index) => {
    let prefix = text.slice(offset, range.start);
    if (compact && index === 0 && prefix.length > 12) {
      const start = Array.from(segmenter.segment(prefix)).at(-12)?.index;
      if (start) prefix = '…' + prefix.slice(start);
    }
    const match = text.slice(range.start, range.end);
    offset = range.end;
    return (
      <Fragment key={`${range.start}:${range.end}`}>
        {prefix}
        <mark className="rounded-[4px] bg-kb-accent-soft px-0.5 font-medium text-kb-ink">{match}</mark>
        {index === ranges.length - 1 ? text.slice(offset) : null}
      </Fragment>
    );
  });
}
