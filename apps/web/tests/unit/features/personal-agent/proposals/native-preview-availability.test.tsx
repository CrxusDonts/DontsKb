import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { NativeProposalContent } from '../../../../../src/features/personal-agent/proposals/native-proposal-content';

vi.mock('../../../../../src/features/editor/document-editor', () => ({
  DocumentEditor: () => (
    <figure className="asset-image" data-asset-id="private">
      <img alt="预览" src="blob:test" />
    </figure>
  ),
}));
it('reports a native image decode failure to the review', async () => {
  const changed = vi.fn();
  render(<NativeProposalContent content={{ type: 'doc', content: [] }} label="正文" onAvailabilityChange={changed} />);
  fireEvent.error(screen.getByAltText('预览'));
  await waitFor(() => expect(changed).toHaveBeenLastCalledWith(false));
});
