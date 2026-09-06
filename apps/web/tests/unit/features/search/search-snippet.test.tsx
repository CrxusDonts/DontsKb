import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SearchSnippet } from '../../../../src/features/search/search-snippet';

describe('SearchSnippet', () => {
  it('marks every case-insensitive NFKC match while preserving display text', () => {
    const { container } = render(
      <SearchSnippet text={'\uff21rchitecture and ARCHITECTURE'} query="architecture" />,
    );

    expect(container.querySelectorAll('mark')).toHaveLength(2);
    expect(container.querySelectorAll('mark')[0]).toHaveTextContent('\uff21rchitecture');
  });

  it('renders matching markup-looking text as escaped plain strings', () => {
    const { container } = render(
      <SearchSnippet text={'Notes <script>alert("unsafe")</script>'} query="<SCRIPT>" />,
    );

    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText('<script>', { selector: 'mark' })).toBeVisible();
    expect(container.innerHTML).toContain('&lt;script&gt;');
  });

  it('marks NFKC matches that compose across source code points', () => {
    const decomposed = 'Cafe\u0301 decisions';
    const { container } = render(
      <SearchSnippet text={decomposed} query="CAFÉ" />,
    );

    expect(container.querySelector('mark')).toHaveTextContent('Cafe\u0301');
    expect(container).toHaveTextContent(decomposed);
  });
});
