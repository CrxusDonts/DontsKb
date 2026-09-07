import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SlashMenu } from '../../../../src/features/editor/slash-menu';
import { slashItems } from '../../../../src/features/editor/slash-items';

describe('SlashMenu', () => {
  it('groups available commands under clear visible category labels', () => {
    render(
      <SlashMenu
        items={[...slashItems]}
        selectedIndex={0}
        position={{ left: 0, top: 0 }}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByText('文本')).toBeVisible();
    expect(screen.getByText('列表')).toBeVisible();
    expect(screen.getByText('高级块')).toBeVisible();
    expect(screen.getByText('媒体')).toBeVisible();
    expect(screen.getAllByRole('option')).toHaveLength(15);
  });
});
