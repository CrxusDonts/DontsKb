import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { slashItems } from '../../../../src/features/editor/menus/slash-items';
import { SlashMenu } from '../../../../src/features/editor/menus/slash-menu';

describe('SlashMenu', () => {
  it('groups available commands under clear visible category labels', async () => {
    render(
      <SlashMenu
        items={[...slashItems]}
        selectedIndex={0}
        anchor={{ getBoundingClientRect: () => new DOMRect(0, 0, 0, 20) }}
        onSelect={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText('基础排版')).toBeVisible());
    expect(screen.getByText('结构区块')).toBeVisible();
    expect(screen.getByText('媒体与图表')).toBeVisible();
    expect(screen.getAllByRole('option')).toHaveLength(21);
    expect(screen.getByText('#')).toBeVisible();
    expect(screen.getByText('##')).toBeVisible();
    expect(screen.getByText('[]')).toBeVisible();
    expect(screen.getByText('>')).toBeVisible();
    expect(screen.getByText('```')).toBeVisible();
    expect(screen.getByText('---')).toBeVisible();
  });
});
