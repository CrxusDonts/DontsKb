import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { ChoiceSelect as Select } from '../../../tests/support/choice-select';
import userEvent from '@testing-library/user-event';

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
    await userEvent.click(screen.getByRole('combobox', { name: '类型' }));
    fireEvent.click(await screen.findByRole('option', { name: '摘录' }));
    await waitFor(() => expect(new FormData(form).get('kind')).toBe('quote'));
  });

  it('accepts immediate navigation while placement is pending', async () => {
    render(<Choice />);
    const trigger = screen.getByRole('combobox', { name: '类型' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(await screen.findByRole('option', { name: '全部' }), { key: 'End' });
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(trigger).toHaveTextContent('摘录'));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('moves between enabled choices and returns focus when the popup is cancelled', async () => {
    render(<Choice />);
    const trigger = screen.getByRole('combobox', { name: '类型' });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'ArrowDown', isComposing: true });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const note = await screen.findByRole('option', { name: '想法' });
    note.focus();
    fireEvent.keyDown(note, { key: 'Enter', isComposing: true });
    expect(screen.getByRole('listbox')).toBeVisible();
    expect(trigger).toHaveTextContent('全部');
    fireEvent.keyDown(note, { key: 'Escape', isComposing: true });
    expect(screen.getByRole('listbox')).toBeVisible();
    fireEvent.keyDown(note, { key: 'ArrowDown' });
    await waitFor(() => expect(screen.getByRole('option', { name: '摘录' })).toHaveFocus());
    fireEvent.keyDown(screen.getByRole('option', { name: '摘录' }), { key: 'Escape' });
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
