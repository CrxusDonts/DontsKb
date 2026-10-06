import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Checkbox } from '../../../src/ui/checkbox';
import { Field } from '../../../src/ui/field';
import { Input } from '../../../src/ui/input';

describe('field contracts', () => {
  it('associates label, description and actionable error with the input', () => {
    render(
      <Field label="标题" description="保存后可以修改" error="请填写标题">
        {props => <Input {...props} />}
      </Field>,
    );
    const input = screen.getByRole('textbox', { name: '标题' });
    expect(input).toHaveAccessibleDescription('保存后可以修改 请填写标题');
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });
  it('keeps mixed state, native submission and label click semantics', () => {
    const changed = vi.fn();
    render(
      <form aria-label="批量">
        <label>
          <Checkbox name="items" value="a" checked mixed onChange={changed} />
          全部选择
        </label>
        <Checkbox aria-label="禁用项" name="items" value="b" checked disabled />
      </form>,
    );
    const input = screen.getByRole('checkbox', { name: '全部选择' });
    expect(input).toHaveAttribute('aria-checked', 'mixed');
    expect((input as HTMLInputElement).indeterminate).toBe(true);
    expect(new FormData(screen.getByRole('form') as HTMLFormElement).getAll('items')).toEqual(['a']);
    fireEvent.click(screen.getByText('全部选择'));
    expect(changed).toHaveBeenCalledOnce();
  });
});
