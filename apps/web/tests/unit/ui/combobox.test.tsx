import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import { Combobox } from '@dontskb/ui/kit/combobox';

function Choice({ removed = false }: { removed?: boolean }) {
  const [value, setValue] = useState('outside');
  return (
    <form aria-label="选择">
      <Combobox aria-label="页面" name="page" value={value} onValueChange={setValue}>
        {!removed ? <option value="a">研究 / 资料</option> : null}
        <option value="b">工作 / 资料</option>
        <option value="c" disabled>
          禁用
        </option>
      </Combobox>
    </form>
  );
}
it('preserves the caller id for native field labels', () => {
  render(
    <>
      <label htmlFor="chosen-page">页面字段</label>
      <Combobox id="chosen-page" aria-label="页面字段" value="a" onValueChange={() => {}}>
        <option value="a">页面 A</option>
      </Combobox>
    </>,
  );
  expect(screen.getByLabelText('页面字段')).toHaveAttribute('role', 'combobox');
});
it('searches through the combobox input while preserving unknown and native form values', async () => {
  render(<Choice />);
  const input = screen.getByRole('combobox', { name: '页面' });
  expect(input).toHaveValue('outside');
  fireEvent.change(input, { target: { value: '工作' } });
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  expect(new FormData(screen.getByRole('form') as HTMLFormElement).get('page')).toBe('outside');
  fireEvent.click(await screen.findByRole('option', { name: '工作 / 资料' }));
  await waitFor(() => expect(new FormData(screen.getByRole('form') as HTMLFormElement).get('page')).toBe('b'));
});
it('does not submit an option removed while the popup is open', async () => {
  const view = render(<Choice />);
  const input = screen.getByRole('combobox', { name: '页面' });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  await screen.findByRole('option', { name: '研究 / 资料' });
  view.rerender(<Choice removed />);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(new FormData(screen.getByRole('form') as HTMLFormElement).get('page')).not.toBe('a');
});

it('announces and commits the empty root option through the keyboard', async () => {
  function RootChoice() {
    const [value, setValue] = useState('a');
    return (
      <Combobox aria-label="目录位置" value={value} onValueChange={setValue}>
        <option value="">根目录</option>
        <option value="a">页面 A</option>
      </Combobox>
    );
  }
  render(<RootChoice />);
  const input = screen.getByRole('combobox', { name: '目录位置' });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  const root = await screen.findByRole('option', { name: '根目录' });
  fireEvent.keyDown(input, { key: 'Home' });
  expect(input).toHaveAttribute('aria-activedescendant', root.id);
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(input).toHaveValue('根目录'));
});

it('opens on keyboard focus and lets the toggle close an already open picker without losing focus', async () => {
  render(<Choice />);
  const input = screen.getByRole('combobox', { name: '页面' });
  fireEvent.focus(input);
  expect(input).toHaveAttribute('aria-expanded', 'true');
  await userEvent.click(screen.getByRole('button', { name: '展开页面' }));
  expect(input).toHaveAttribute('aria-expanded', 'false');
  expect(input).toHaveFocus();
});
