import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { SegmentedControl } from '../../../src/ui/segmented-control';

function Choice() {
  const [value, setValue] = useState('standard');
  return (
    <SegmentedControl
      label="正文宽度"
      value={value}
      onChange={setValue}
      items={[
        { value: 'standard', label: '标准' },
        { value: 'unavailable', label: '不可用', disabled: true },
        { value: 'wide', label: '宽版' },
      ]}
    />
  );
}

describe('SegmentedControl keyboard choice', () => {
  it('moves focus and choice past disabled options without submitting the surrounding form', () => {
    render(
      <form>
        <Choice />
      </form>,
    );
    const standard = screen.getByRole('button', { name: '标准' });
    standard.focus();
    fireEvent.keyDown(standard, { key: 'ArrowRight' });
    const wide = screen.getByRole('button', { name: '宽版' });
    expect(wide).toHaveFocus();
    expect(wide).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '不可用' })).toBeDisabled();
    expect(wide).toHaveAttribute('type', 'button');
    fireEvent.keyDown(wide, { key: 'Home' });
    expect(standard).toHaveFocus();
    expect(standard).toHaveAttribute('aria-pressed', 'true');
  });
});
