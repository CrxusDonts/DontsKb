import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Segmented } from '@dontskb/ui/kit/segmented';

function Choice() {
  const [value, setValue] = useState('standard');
  return (
    <Segmented
      aria-label="正文宽度"
      value={value}
      onValueChange={setValue}
      options={[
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
    const standard = screen.getByRole('radio', { name: '标准' });
    standard.focus();
    fireEvent.keyDown(standard, { key: 'ArrowRight' });
    const wide = screen.getByRole('radio', { name: '宽版' });
    expect(wide).toHaveFocus();
    expect(wide).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: '不可用' })).toBeDisabled();
    expect(wide).toHaveAttribute('type', 'button');
    fireEvent.keyDown(wide, { key: 'Home' });
    expect(standard).toHaveFocus();
    expect(standard).toHaveAttribute('aria-checked', 'true');
  });
});
