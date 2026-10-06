import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Select } from '../../../src/ui/select';

function Choice({ name }: { name?: string }) {
  const [value, setValue] = useState('');
  return (
    <Select aria-label="类型" name={name} value={value} onValueChange={setValue}>
      <option value="">全部</option>
      <option value="note">想法</option>
      <option value="disabled" disabled>
        不可用
      </option>
      <option value="quote">摘录</option>
    </Select>
  );
}

describe('Select application contract', () => {
  it('keeps empty values and writes the selected value to the surrounding native form', async () => {
    render(
      <form aria-label="筛选">
        <Choice name="kind" />
      </form>,
    );
    const form = screen.getByRole('form', { name: '筛选' }) as HTMLFormElement;
    expect(new FormData(form).get('kind')).toBe('');
    fireEvent.click(screen.getByRole('combobox', { name: '类型' }));
    fireEvent.click(await screen.findByRole('option', { name: '摘录' }));
    await waitFor(() => expect(new FormData(form).get('kind')).toBe('quote'));
  });

  it('accepts immediate navigation on the trigger while placement is pending', () => {
    render(<Choice />);
    const trigger = screen.getByRole('combobox', { name: '类型' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'End' });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(trigger).toHaveTextContent('摘录');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('moves between enabled choices and returns focus when the popup is cancelled', async () => {
    render(<Choice />);
    const trigger = screen.getByRole('combobox', { name: '类型' });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const note = await screen.findByRole('option', { name: '想法' });
    note.focus();
    fireEvent.keyDown(note, { key: 'ArrowDown' });
    await waitFor(() => expect(screen.getByRole('option', { name: '摘录' })).toHaveFocus());
    fireEvent.keyDown(screen.getByRole('option', { name: '摘录' }), { key: 'Escape' });
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
